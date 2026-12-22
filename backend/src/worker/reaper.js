import { env } from '../config/env.js';
import { brokerPool, withBrokerTransaction } from '../config/db.js';
import { revokeEphemeralUser } from '../services/provisioner.js';
import {
  clearLease,
  getExpiredLeaseIds,
  scheduleLeaseExpiration,
} from '../services/leaseStore.js';
import { appendAuditEvent } from '../services/audit.js';

const MAX_BATCH_SIZE = 50;
const DB_SWEEP_EVERY_TICKS = 5;
const VALID_REVOCATION_STATUSES = new Set(['EXPIRED', 'REVOKED']);

// Deduplicates concurrent revoke calls for the same request ID within this Node process
const inFlightRevocations = new Map();

let isRunning = false;
let timer = null;
let activeTickPromise = null;
let tickCount = 0;

async function safeClearLease(requestId) {
  try {
    await clearLease(requestId);
  } catch (err) {
    console.error(
      `[reaper] Failed to clear Redis lease metadata for ${requestId}:`,
      err.message
    );
  }
}

async function revokeTargetRoleSafely(dbUsername) {
  try {
    return await revokeEphemeralUser(dbUsername);
  } catch (err) {
    // 42704 = undefined_object: tolerate races where another replica already dropped the role
    if (err?.code === '42704' && String(err.message ?? '').includes(dbUsername)) {
      return { existed: false, terminatedSessions: 0 };
    }
    throw err;
  }
}

async function executeRevocation({ requestId, actorId, nextStatus, reason }) {
  const { rows } = await brokerPool.query(
    `
    SELECT id, ticket_id, db_username, status, expires_at
    FROM access_requests
    WHERE id = $1;
    `,
    [requestId]
  );

  if (rows.length === 0) {
    await safeClearLease(requestId);
    return {
      updated: false,
      status: null,
      dbUsername: null,
      dbRoleExisted: false,
      terminatedSessions: 0,
      reason: 'NOT_FOUND',
    };
  }

  const current = rows[0];
  if (current.status !== 'ACTIVE') {
    await safeClearLease(requestId);
    return {
      updated: false,
      status: current.status,
      dbUsername: current.db_username,
      dbRoleExisted: false,
      terminatedSessions: 0,
    };
  }

  // Drop the target Postgres role BEFORE updating Broker DB state.
  // If the target DB is unreachable, the lease stays ACTIVE and due in Redis so the reaper retries.
  const { existed, terminatedSessions } = current.db_username
    ? await revokeTargetRoleSafely(current.db_username)
    : { existed: false, terminatedSessions: 0 };

  const txResult = await withBrokerTransaction(async (client) => {
    const lockedRes = await client.query(
      `
      SELECT id, ticket_id, db_username, status, expires_at
      FROM access_requests
      WHERE id = $1
      FOR UPDATE;
      `,
      [requestId]
    );

    const locked = lockedRes.rows[0];
    if (!locked || locked.status !== 'ACTIVE') {
      return {
        updated: false,
        status: locked?.status ?? null,
        dbUsername: locked?.db_username ?? null,
        dbRoleExisted: existed,
        terminatedSessions,
      };
    }

    const revokedAt = new Date();
    const resolvedReason =
      reason ||
      (nextStatus === 'EXPIRED' ? 'TTL elapsed' : 'Manual revocation');

    await client.query(
      `
      UPDATE access_requests
      SET status = $2,
          revoked_at = $3,
          revoked_by = $4,
          updated_at = $3
      WHERE id = $1;
      `,
      [requestId, nextStatus, revokedAt, String(actorId)]
    );

    await appendAuditEvent(client, {
      requestId,
      eventType: nextStatus,
      actorId: String(actorId),
      ticketId: locked.ticket_id,
      details: {
        dbUsername: locked.db_username,
        dbRoleExisted: existed,
        terminatedSessions,
        revokedAt: revokedAt.toISOString(),
        expiresAt: locked.expires_at
          ? new Date(locked.expires_at).toISOString()
          : null,
        reason: resolvedReason,
      },
    });

    return {
      updated: true,
      status: nextStatus,
      dbUsername: locked.db_username,
      dbRoleExisted: existed,
      terminatedSessions,
    };
  });

  await safeClearLease(requestId);
  return txResult;
}

/**
 * Shared revocation engine used by both the background expiry reaper and manual
 * Done / Revoke endpoints. Safe to invoke concurrently and repeatedly.
 */
export async function revokeLease({
  requestId,
  actorId,
  nextStatus = 'REVOKED',
  reason = '',
}) {
  if (!requestId || typeof requestId !== 'string') {
    throw new Error('revokeLease requires a valid requestId');
  }
  if (!actorId || typeof actorId !== 'string') {
    throw new Error('revokeLease requires a valid actorId');
  }
  if (!VALID_REVOCATION_STATUSES.has(nextStatus)) {
    throw new Error(`Unsupported revocation status: ${nextStatus}`);
  }

  const existingPromise = inFlightRevocations.get(requestId);
  if (existingPromise) {
    const settled = await existingPromise;
    return {
      ...settled,
      updated: false,
      alreadyInFlight: true,
    };
  }

  const workPromise = executeRevocation({
    requestId,
    actorId,
    nextStatus,
    reason,
  });

  inFlightRevocations.set(requestId, workPromise);
  try {
    return await workPromise;
  } finally {
    inFlightRevocations.delete(requestId);
  }
}

async function fetchDbExpiredIds(limit = MAX_BATCH_SIZE) {
  const { rows } = await brokerPool.query(
    `
    SELECT id
    FROM access_requests
    WHERE status = 'ACTIVE'
      AND expires_at IS NOT NULL
      AND expires_at <= NOW()
    ORDER BY expires_at ASC
    LIMIT $1;
    `,
    [limit]
  );
  return rows.map((row) => row.id);
}

/**
 * Startup recovery: revokes any leases that expired while the broker was offline
 * and re-registers remaining active lease deadlines in the Redis ZSET.
 */
export async function reconcileActiveLeases() {
  const { rows } = await brokerPool.query(
    `
    SELECT id, expires_at
    FROM access_requests
    WHERE status = 'ACTIVE'
      AND expires_at IS NOT NULL
    ORDER BY expires_at ASC;
    `
  );

  const nowMs = Date.now();
  let rehydrated = 0;
  let expired = 0;

  for (const row of rows) {
    try {
      const expiresAtMs = new Date(row.expires_at).getTime();
      if (!Number.isFinite(expiresAtMs)) {
        console.warn(`[reaper] Skipping lease ${row.id} with invalid expires_at`);
        continue;
      }

      if (expiresAtMs <= nowMs) {
        await revokeLease({
          requestId: row.id,
          actorId: 'system:reaper',
          nextStatus: 'EXPIRED',
          reason: 'TTL expired while broker was offline',
        });
        expired += 1;
      } else {
        await scheduleLeaseExpiration(row.id, expiresAtMs);
        rehydrated += 1;
      }
    } catch (err) {
      console.error(
        `[reaper] Startup reconciliation failed for ${row.id}:`,
        err.message
      );
    }
  }

  console.log(
    `[reaper] Reconciliation complete (rehydrated=${rehydrated}, expired=${expired})`
  );
}

/**
 * Runs one expiry polling cycle using Redis ZSET first, plus a periodic PostgreSQL
 * fallback sweep in case Redis was restarted or temporarily unreachable.
 */
export async function runReaperTick() {
  tickCount += 1;
  const dueIds = new Set();

  let redisFailed = false;
  try {
    const redisIds = await getExpiredLeaseIds(Date.now(), MAX_BATCH_SIZE);
    for (const id of redisIds) {
      dueIds.add(id);
    }
  } catch (err) {
    redisFailed = true;
    console.error('[reaper] Failed reading Redis expiration queue:', err.message);
  }

  if (redisFailed || tickCount % DB_SWEEP_EVERY_TICKS === 0) {
    try {
      const dbIds = await fetchDbExpiredIds(MAX_BATCH_SIZE);
      for (const id of dbIds) {
        dueIds.add(id);
      }
    } catch (err) {
      console.error('[reaper] Failed reading DB expiration fallback:', err.message);
    }
  }

  for (const requestId of dueIds) {
    try {
      const result = await revokeLease({
        requestId,
        actorId: 'system:reaper',
        nextStatus: 'EXPIRED',
        reason: 'TTL elapsed',
      });
      if (result.updated) {
        console.log(
          `[reaper] Expired ${result.dbUsername ?? requestId} (terminated=${result.terminatedSessions})`
        );
      }
    } catch (err) {
      console.error(`[reaper] Failed to expire lease ${requestId}:`, err.message);
    }
  }
}

function scheduleNextTick() {
  if (!isRunning) return;
  timer = setTimeout(async () => {
    timer = null;
    if (!isRunning) return;

    activeTickPromise = runReaperTick();
    try {
      await activeTickPromise;
    } finally {
      activeTickPromise = null;
      scheduleNextTick();
    }
  }, env.REAPER_INTERVAL_MS);
}

export function startReaper() {
  if (isRunning) return;
  isRunning = true;
  console.log(`[reaper] Started (interval=${env.REAPER_INTERVAL_MS}ms)`);
  scheduleNextTick();
}

export async function stopReaper() {
  isRunning = false;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (activeTickPromise) {
    await activeTickPromise;
  }
  console.log('[reaper] Stopped');
}