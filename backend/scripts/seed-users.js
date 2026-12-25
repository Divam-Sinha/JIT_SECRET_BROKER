import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { Client } = pg;

function requireEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function upsertUser(client, { email, name, role, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, 10);

  const { rows } = await client.query(
    `
    INSERT INTO users (email, name, role, password_hash, is_active, created_at, updated_at)
    VALUES ($1, $2, $3, $4, TRUE, NOW(), NOW())
    ON CONFLICT (email)
    DO UPDATE SET
      name = EXCLUDED.name,
      role = EXCLUDED.role,
      password_hash = EXCLUDED.password_hash,
      is_active = TRUE,
      updated_at = NOW()
    RETURNING id, email, name, role;
    `,
    [normalizedEmail, name.trim(), role, passwordHash]
  );

  return rows[0];
}

async function main() {
  const brokerDbUrl = requireEnv('BROKER_DB_URL');
  const devPassword = requireEnv('SEED_DEV_PASSWORD');
  const adminPassword = requireEnv('SEED_ADMIN_PASSWORD');

  const devEmail = process.env.SEED_DEV_EMAIL || 'dev@example.com';
  const devName = process.env.SEED_DEV_NAME || 'Demo Developer';
  const adminEmail = process.env.SEED_ADMIN_EMAIL || 'admin@example.com';
  const adminName = process.env.SEED_ADMIN_NAME || 'Demo Admin';

  if (devEmail.trim().toLowerCase() === adminEmail.trim().toLowerCase()) {
    throw new Error('SEED_DEV_EMAIL and SEED_ADMIN_EMAIL must be different');
  }

  const client = new Client({
    connectionString: brokerDbUrl,
    connectionTimeoutMillis: 15_000,
  });

  await client.connect();
  try {
    const dev = await upsertUser(client, {
      email: devEmail,
      name: devName,
      role: 'DEVELOPER',
      password: devPassword,
    });
    const admin = await upsertUser(client, {
      email: adminEmail,
      name: adminName,
      role: 'ADMIN',
      password: adminPassword,
    });

    console.log('Seeded users:');
    console.log(`  DEVELOPER: ${dev.email} (${dev.id})`);
    console.log(`  ADMIN:     ${admin.email} (${admin.id})`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`[seed-users] Error: ${err.message}`);
  process.exit(1);
});