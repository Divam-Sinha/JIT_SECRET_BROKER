import pg from 'pg';
import { env } from './env.js';
import { decryptSecret } from '../services/crypto.js';

const { Pool, Client } = pg;

// Persistent pool for the broker's own state database (users, requests, audit log)
export const brokerPool = new Pool({
  connectionString: env.BROKER_DB_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

// Prevent unhandled 'error' events on idle clients from crashing the process
brokerPool.on('error', (err) => {
  console.error('[db:broker] Unexpected idle client error:', err.message);
});

/**
 * Runs a callback inside an atomic PostgreSQL transaction on the Broker DB.
 * Used when updating access_requests and appending to the hash-chained audit_log together.
 */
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

/**
 * Decrypts the hidden Target DB master DSN on demand, opens a short-lived
 * privileged connection strictly for role provisioning or revocation, and closes it immediately.
 */
export async function withTargetClient(callback) {
  let decryptedDsn = decryptSecret(env.TARGET_DB_ENCRYPTED_DSN);

  const client = new Client({
    connectionString: decryptedDsn,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
  });

  // Drop local reference to the plaintext DSN immediately after passing it to Client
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