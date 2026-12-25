import pg from 'pg';
import { env } from './env.js';
import { decryptSecret } from '../services/crypto.js';

const { Pool, Client } = pg;

export const brokerPool = new Pool({
  connectionString: env.BROKER_DB_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
});

brokerPool.on('error', (err) => {
  console.error('[db:broker] Unexpected idle client error:', err.message);
});

export async function withBrokerTransaction(callback) {
  const client = await brokerPool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[db:broker] Rollback failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function withTargetClient(callback) {
  let decryptedDsn = decryptSecret(env.TARGET_DB_ENCRYPTED_DSN);

  const client = new Client({
    connectionString: decryptedDsn,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 15_000,
  });

  decryptedDsn = null;

  try {
    await client.connect();
    return await callback(client);
  } finally {
    try {
      await client.end();
    } catch (closeErr) {
      console.error('[db:target] Failed to close target client cleanly:', closeErr.message);
    }
  }
}

export async function verifyBrokerDbConnection() {
  const { rows } = await brokerPool.query('SELECT 1 AS ok');
  if (!rows[0]?.ok) {
    throw new Error('Broker DB health check returned unexpected result');
  }
}

export async function closeBrokerDb() {
  await brokerPool.end();
}