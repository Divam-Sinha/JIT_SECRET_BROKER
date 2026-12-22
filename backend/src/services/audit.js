import { brokerPool, withBrokerTransaction } from '../config/db.js';
import { computeAuditHash, safeHashEquals } from './crypto.js';

export const GENESIS_HASH = 'GENESIS';

// Fixed integer key for PostgreSQL transaction-scoped advisory lock.
// Serializes concurrent audit writes so two transactions can never fork the hash chain.
const AUDIT_CHAIN_LOCK_ID = 73910421;

function normalizeDetails(details) {
  if (details === undefined || details === null) {
    return {};
  }
  return JSON.parse(JSON.stringify(details));
}

function buildHashPayload({
  requestId,
  eventType,
  actorId,
  ticketId,
  details,
  createdAt,
}) {
  return {
    requestId: String(requestId),
    eventType: String(eventType),
    actorId: String(actorId),
    ticketId: String(ticketId),
    details: normalizeDetails(details),
    createdAt: new Date(createdAt).toISOString(),
  };
}

function formatAuditRow(row) {
  return {
    seq: Number(row.seq),
    requestId: row.request_id,
    eventType: row.event_type,
    actorId: row.actor_id,
    ticketId: row.ticket_id,
    details: row.details,
    prevHash: row.prev_hash,
    eventHash: row.event_hash,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/**
 * Appends a tamper-evident, hash-chained entry to audit_log using an existing
 * PostgreSQL transaction client (from withBrokerTransaction).
 */
export async function appendAuditEvent(
  client,
  { requestId, eventType, actorId, ticketId, details = {} }
) {
  if (!client || typeof client.query !== 'function') {
    throw new Error('appendAuditEvent requires an active PostgreSQL transaction client');
  }

  // Acquire transaction-scoped lock so parallel approvals/revocations stay strictly linear
  await client.query('SELECT pg_advisory_xact_lock($1);', [AUDIT_CHAIN_LOCK_ID]);

  const latestRes = await client.query(
    'SELECT event_hash FROM audit_log ORDER BY seq DESC LIMIT 1;'
  );
  const prevHash = latestRes.rows[0]?.event_hash ?? GENESIS_HASH;

  const createdAt = new Date();
  const normalizedDetails = normalizeDetails(details);
  const payload = buildHashPayload({
    requestId,
    eventType,
    actorId,
    ticketId,
    details: normalizedDetails,
    createdAt,
  });

  const eventHash = computeAuditHash(prevHash, payload);

  const insertRes = await client.query(
    `
    INSERT INTO audit_log (
      request_id,
      event_type,
      actor_id,
      ticket_id,
      details,
      prev_hash,
      event_hash,
      created_at
    )
    VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
    RETURNING seq, request_id, event_type, actor_id, ticket_id, details, prev_hash, event_hash, created_at;
    `,
    [
      String(requestId),
      String(eventType),
      String(actorId),
      String(ticketId),
      JSON.stringify(normalizedDetails),
      prevHash,
      eventHash,
      createdAt,
    ]
  );

  return formatAuditRow(insertRes.rows[0]);
}

/**
 * Convenience helper for recording a standalone audit event in its own transaction.
 */
export async function recordAuditEvent(event) {
  return withBrokerTransaction((client) => appendAuditEvent(client, event));
}

/**
 * Fetches recent audit events (newest first), with optional ticketId / requestId filters.
 */
export async function listAuditEvents({
  limit = 50,
  offset = 0,
  ticketId,
  requestId,
} = {}) {
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 200);
  const safeOffset = Math.max(Number.parseInt(offset, 10) || 0, 0);

  const conditions = [];
  const params = [];

  if (ticketId) {
    params.push(ticketId);
    conditions.push(`ticket_id = $${params.length}`);
  }
  if (requestId) {
    params.push(requestId);
    conditions.push(`request_id = $${params.length}`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  params.push(safeLimit, safeOffset);

  const { rows } = await brokerPool.query(
    `
    SELECT seq, request_id, event_type, actor_id, ticket_id, details, prev_hash, event_hash, created_at
    FROM audit_log
    ${whereClause}
    ORDER BY seq DESC
    LIMIT $${params.length - 1}
    OFFSET $${params.length};
    `,
    params
  );

  return rows.map(formatAuditRow);
}

/**
 * Recomputes every SHA-256 hash from GENESIS to the latest row to detect any
 * retroactive edits, insertions, reordering, or deletions in audit_log.
 */
export async function verifyAuditChain() {
  const { rows } = await brokerPool.query(
    `
    SELECT seq, request_id, event_type, actor_id, ticket_id, details, prev_hash, event_hash, created_at
    FROM audit_log
    ORDER BY seq ASC;
    `
  );

  const verifiedAt = new Date().toISOString();
  let expectedPrevHash = GENESIS_HASH;

  for (const row of rows) {
    if (!safeHashEquals(row.prev_hash, expectedPrevHash)) {
      return {
        valid: false,
        totalEntries: rows.length,
        headHash: expectedPrevHash,
        verifiedAt,
        brokenAtSeq: Number(row.seq),
        reason: 'Chain link mismatch (possible row deletion or reordering)',
      };
    }

    const payload = buildHashPayload({
      requestId: row.request_id,
      eventType: row.event_type,
      actorId: row.actor_id,
      ticketId: row.ticket_id,
      details: row.details,
      createdAt: row.created_at,
    });

    const expectedEventHash = computeAuditHash(row.prev_hash, payload);
    if (!safeHashEquals(row.event_hash, expectedEventHash)) {
      return {
        valid: false,
        totalEntries: rows.length,
        headHash: expectedPrevHash,
        verifiedAt,
        brokenAtSeq: Number(row.seq),
        reason: 'Payload hash mismatch (audit record was modified)',
      };
    }

    expectedPrevHash = row.event_hash;
  }

  return {
    valid: true,
    totalEntries: rows.length,
    headHash: expectedPrevHash,
    verifiedAt,
    brokenAtSeq: null,
    reason: null,
  };
}