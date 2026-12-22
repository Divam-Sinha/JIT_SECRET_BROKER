import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Always load backend/.env regardless of which directory node is started from
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const emptyToUndefined = (val) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const envSchema = z.object({
  PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65535).default(4000)
  ),
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'test', 'production']).default('development')
  ),
  FRONTEND_ORIGIN: z.preprocess(
    emptyToUndefined,
    z.string().url().default('http://localhost:5173')
  ),

  BROKER_DB_URL: z
    .string()
    .min(1, 'BROKER_DB_URL is required')
    .refine(
      (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
      'BROKER_DB_URL must be a valid PostgreSQL connection string'
    ),

  // Strict AES-256-GCM ciphertext format: 12-byte IV (24 hex) : 16-byte Tag (32 hex) : ciphertext hex
  // Prevents accidentally pasting a plaintext postgres:// master DSN into .env
  TARGET_DB_ENCRYPTED_DSN: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]+$/,
      'TARGET_DB_ENCRYPTED_DSN must be an AES-256-GCM encrypted string (run: npm run encrypt-dsn)'
    ),

  TARGET_DB_PUBLIC_HOST: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('localhost')
  ),
  TARGET_DB_PUBLIC_PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65535).default(5433)
  ),
  TARGET_DB_NAME: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('payments_db')
  ),

  REDIS_URL: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('redis://localhost:6379')
  ),

  BROKER_MASTER_KEK: z
    .string()
    .regex(
      /^[0-9a-fA-F]{64}$/,
      'BROKER_MASTER_KEK must be a 64-character hex string (32 bytes for AES-256-GCM)'
    ),

  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('8h')
  ),

  MAX_TTL_MINUTES: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(240).default(60)
  ),
  REAPER_INTERVAL_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(500).max(60000).default(2000)
  ),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('\n[env] Invalid or missing environment variables:\n');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  console.error('\nFix backend/.env and restart the server.\n');
  process.exit(1);
}

export const env = Object.freeze(parsed.data);