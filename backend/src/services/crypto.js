import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit NIST-recommended IV for GCM (24 hex chars)
const AUTH_TAG_LENGTH = 16; // 128-bit authentication tag (32 hex chars)

const KEY_HEX_RE = /^[0-9a-fA-F]{64}$/;
const CIPHERTEXT_RE = /^[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]+$/;

function getKeyBuffer(keyHex = process.env.BROKER_MASTER_KEK) {
  if (typeof keyHex !== 'string' || !KEY_HEX_RE.test(keyHex)) {
    throw new Error('Invalid AES-256-GCM key: expected a 64-character hex string');
  }
  return Buffer.from(keyHex, 'hex');
}

/**
 * Encrypts a plaintext string with AES-256-GCM using a fresh random IV.
 * Output format: <24-hex iv>:<32-hex authTag>:<hex ciphertext>
 */
export function encryptSecret(plaintext, keyHex) {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new Error('Cannot encrypt empty or non-string secret');
  }

  const key = getKeyBuffer(keyHex);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts and authenticates an AES-256-GCM payload.
 * Throws if the ciphertext, IV, or auth tag has been altered.
 */
export function decryptSecret(payload, keyHex) {
  if (typeof payload !== 'string' || !CIPHERTEXT_RE.test(payload)) {
    throw new Error('Malformed encrypted secret payload');
  }

  const [ivHex, authTagHex, ciphertextHex] = payload.split(':');
  const key = getKeyBuffer(keyHex);
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

/**
 * Generates an ephemeral PostgreSQL username matching ^jit_dev_[a-f0-9]{8}$
 */
export function generateEphemeralUsername() {
  return `jit_dev_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Generates a 192-bit URL/CLI-safe password (no quotes or shell-breaking characters).
 */
export function generateEphemeralPassword() {
  return crypto.randomBytes(24).toString('base64url');
}

/**
 * Recursively sorts object keys and drops undefined properties so JavaScript objects
 * and PostgreSQL JSONB round-trips always produce identical canonical JSON.
 */
function canonicalize(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalize(item)));
  }

  const sorted = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== undefined) {
      sorted[key] = canonicalize(value[key]);
    }
  }
  return sorted;
}

/**
 * Computes a deterministic SHA-256 hash linking an audit event to the previous row's hash.
 */
export function computeAuditHash(prevHash, payload) {
  const canonicalJson = JSON.stringify(canonicalize(payload));
  return crypto
    .createHash('sha256')
    .update(`${prevHash}:${canonicalJson}`, 'utf8')
    .digest('hex');
}

/**
 * Constant-time hex hash comparison to avoid timing side channels.
 */
export function safeHashEquals(hashA, hashB) {
  if (typeof hashA !== 'string' || typeof hashB !== 'string') {
    return false;
  }
  const bufA = Buffer.from(hashA, 'utf8');
  const bufB = Buffer.from(hashB, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}