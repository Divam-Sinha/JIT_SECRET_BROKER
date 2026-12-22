import { redis } from '../config/redis.js';
import { encryptSecret, decryptSecret } from './crypto.js';

const EXPIRY_ZSET_KEY = 'jit:expirations';
const ONE_TIME_PREFIX = 'jit:once:';

// Atomic GET + DEL script (behaves identically to GETDEL and works across all Redis versions)
const ATOMIC_GETDEL_LUA = `
  local val = redis.call('GET', KEYS[1])
  if val then
    redis.call('DEL', KEYS[1])
  end
  return val
`;

function oneTimeKey(requestId) {
  if (typeof requestId !== 'string' || requestId.trim() === '') {
    throw new Error('Invalid requestId for lease store');
  }
  return `${ONE_TIME_PREFIX}${requestId}`;
}

function toTimestampMs(expiresAt) {
  const ms = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (!Number.isFinite(ms)) {
    throw new Error('Invalid expiresAt timestamp');
  }
  return ms;
}

function assertPipelineSuccess(results) {
  if (!Array.isArray(results)) {
    throw new Error('Redis transaction returned no results');
  }
  for (const [err] of results) {
    if (err) {
      throw err;
    }
  }
}

/**
 * Atomically stores the AES-256-GCM encrypted one-time password with a TTL
 * AND registers the lease deadline in the Redis Sorted Set (ZSET) for the reaper.
 */
export async function registerActiveLease(requestId, plaintextPassword, expiresAt) {
  const expiresAtMs = toTimestampMs(expiresAt);
  const ttlSeconds = Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 1000));
  const encryptedPassword = encryptSecret(plaintextPassword);

  const results = await redis
    .multi()
    .set(oneTimeKey(requestId), encryptedPassword, 'EX', ttlSeconds)
    .zadd(EXPIRY_ZSET_KEY, expiresAtMs, requestId)
    .exec();

  assertPipelineSuccess(results);
}

/**
 * Registers or updates a lease deadline in the expiration ZSET without creating a secret.
 * Used during startup recovery if Redis was restarted while active leases still exist in Postgres.
 */
export async function scheduleLeaseExpiration(requestId, expiresAt) {
  const expiresAtMs = toTimestampMs(expiresAt);
  await redis.zadd(EXPIRY_ZSET_KEY, expiresAtMs, requestId);
}

/**
 * Burn-after-reading: atomically fetches and deletes the encrypted password from Redis,
 * then decrypts it in memory. Returns null if already revealed, revoked, or expired.
 */
export async function consumeOneTimeSecret(requestId) {
  const encryptedPassword = await redis.eval(
    ATOMIC_GETDEL_LUA,
    1,
    oneTimeKey(requestId)
  );

  if (!encryptedPassword) {
    return null;
  }

  return decryptSecret(encryptedPassword);
}

/**
 * Checks whether the one-time credential is still waiting to be revealed (without consuming it).
 */
export async function hasUnrevealedSecret(requestId) {
  const exists = await redis.exists(oneTimeKey(requestId));
  return exists === 1;
}

/**
 * Returns request IDs whose expiration score is <= nowMs, bounded per poll tick.
 */
export async function getExpiredLeaseIds(nowMs = Date.now(), limit = 50) {
  return redis.zrangebyscore(EXPIRY_ZSET_KEY, '-inf', nowMs, 'LIMIT', 0, limit);
}

/**
 * Atomically removes the lease from the expiration ZSET and wipes any unrevealed secret.
 * Safe to call repeatedly (idempotent).
 */
export async function clearLease(requestId) {
  const results = await redis
    .multi()
    .zrem(EXPIRY_ZSET_KEY, requestId)
    .del(oneTimeKey(requestId))
    .exec();

  assertPipelineSuccess(results);
}