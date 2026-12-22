import { Router } from 'express';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { brokerPool, withBrokerTransaction } from '../config/db.js';
import { authenticate, requireRole, ROLES } from '../middleware/auth.js';
import {
  apiRateLimiter,
  sensitiveActionRateLimiter,
} from '../middleware/rateLimit.js';
import {
  validate,
  createRequestSchema,
  requestIdParamSchema,
  rejectRequestSchema,
  listRequestsQuerySchema,
} from '../middleware/validate.js';
import {
  createEphemeralUser,
  revokeEphemeralUser,
} from '../services/provisioner.js';
import {
  registerActiveLease,
  consumeOneTimeSecret,
  hasUnrevealedSecret,
  clearLease,
} from '../services/leaseStore.js';
import { appendAuditEvent } from '../services/audit.js';
import { revokeLease } from '../worker/reaper.js';

const router = Router();

const SELECT_REQUEST_WITH_USERS = `
  SELECT
    r.id,
    r.developer_id,
    dev.name AS developer_name,
    dev.email AS developer_email,
    r.ticket_id,
    r.access_level,
    r.ttl_minutes,
    r.reason,
    r.status,
    r.approver_id,
    appr.name AS approver_name,
    appr.email AS approver_email,
    r.approved_at,
    r.rejected_by,
    r.rejected_at,
    r.rejection_reason,
    r.db_username,
    r.credential_revealed_at,
    r.expires_at,
    r.revoked_at,
    r.revoked_by,
    r.created_at,
    r.updated_at
  FROM access_requests r
  LEFT JOIN users dev ON dev.id = r.developer_id
  LEFT JOIN users appr ON appr.id = r.approver_id
`;

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function formatRequestRow(row, hasUnrevealedCredential = false) {
  return {
    id: row.id,
    developerId: row.developer_id,
    developerName: row.developer_name ?? null,
    developerEmail: row.developer_email ?? null,
    ticketId: row.ticket_id,
    accessLevel: row.access_level,
    ttlMinutes: Number(row.ttl_minutes),
    reason: row.reason ?? '',
    status: row.status,
    approverId: row.approver_id ?? null,
    approverName: row.approver_name ?? null,
    approverEmail: row.approver_email ?? null,
    approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
    rejectedBy: row.rejected_by ?? null,
    rejectedAt: row.rejected_at ? new Date(row.rejected_at).toISOString() : null,
    rejectionReason: row.rejection_reason ?? null,
    dbUsername: row.db_username ?? null,
    credentialRevealedAt: row.credential_revealed_at
      ? new Date(row.credential_revealed_at).toISOString()
      : null,
    hasUnrevealedCredential,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    revokedBy: row.revoked_by ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

async function fetchRequestById(requestId) {
  const { rows } = await brokerPool.query(
    `${SELECT_REQUEST_WITH_USERS} WHERE r.id = $1 LIMIT 1;`,
    [requestId]
  );
  return rows[0] ?? null;
}

async function checkUnrevealedFlag(row) {
  if (
    row.status !== 'ACTIVE' ||
    row.credential_revealed_at !== null ||
    !row.expires_at ||
    new Date(row.expires_at).getTime() <= Date.now()
  ) {
    return false;
  }

  try {
    return await hasUnrevealedSecret(row.id);
  } catch (err) {
    console.error(
      `[requests] Could not check Redis unrevealed state for ${row.id}:`,
      err.message
    );
    return false;
  }
}

function buildPostgresUri({ host, port, database, username, password }) {
  const encodedUser = encodeURIComponent(username);
  const encodedPass = encodeURIComponent(password);
  const encodedDb = encodeURIComponent(database);
  return `postgresql://${encodedUser}:${encodedPass}@${host}:${port}/${encodedDb}`;
}

// Every requests endpoint requires a valid Bearer JWT
router.use(authenticate);

/**
 * GET /api/requests
 * Admins see all requests; developers see only their own requests.
 */
router.get(
  '/',
  apiRateLimiter,
  validate({ query: listRequestsQuerySchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');

      const { status, ticketId, limit, offset } = req.validated.query;
      const conditions = [];
      const params = [];

      if (req.user.role !== ROLES.ADMIN) {
        params.push(req.user.id);
        conditions.push(`r.developer_id = $${params.length}`);
      }
      if (status) {
        params.push(status);
        conditions.push(`r.status = $${params.length}`);
      }
      if (ticketId) {
        params.push(ticketId);
        conditions.push(`r.ticket_id = $${params.length}`);
      }

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      params.push(limit, offset);

      const { rows } = await brokerPool.query(
        `
        ${SELECT_REQUEST_WITH_USERS}
        ${whereClause}
        ORDER BY r.created_at DESC
        LIMIT $${params.length - 1}
        OFFSET $${params.length};
        `,
        params
      );

      const requests = await Promise.all(
        rows.map(async (row) =>
          formatRequestRow(row, await checkUnrevealedFlag(row))
        )
      );

      return res.status(200).json({ requests });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * GET /api/requests/:id
 * Returns one request if the caller is an admin or the original requester.
 */
router.get(
  '/:id',
  apiRateLimiter,
  validate({ params: requestIdParamSchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');

      const { id } = req.validated.params;
      const row = await fetchRequestById(id);

      if (!row) {
        return res.status(404).json({ error: 'Access request not found.' });
      }

      if (req.user.role !== ROLES.ADMIN && row.developer_id !== req.user.id) {
        return res.status(403).json({
          error: 'Forbidden: you can only view your own access requests.',
        });
      }

      const hasUnrevealed = await checkUnrevealedFlag(row);
      return res.status(200).json({
        request: formatRequestRow(row, hasUnrevealed),
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * POST /api/requests
 * Step 1: Submit a ticket-tied access request (PENDING; no DB login created yet).
 */
router.post(
  '/',
  requireRole(ROLES.DEVELOPER, ROLES.ADMIN),
  sensitiveActionRateLimiter,
  validate({ body: createRequestSchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');

      const { ticketId, accessLevel, ttlMinutes, reason } = req.validated.body;
      const requestId = crypto.randomUUID();
      const now = new Date();

      await withBrokerTransaction(async (client) => {
        await client.query(
          `
          INSERT INTO access_requests (
            id,
            developer_id,
            ticket_id,
            access_level,
            ttl_minutes,
            reason,
            status,
            created_at,
            updated_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7, $7);
          `,
          [requestId, req.user.id, ticketId, accessLevel, ttlMinutes, reason, now]
        );

        await appendAuditEvent(client, {
          requestId,
          eventType: 'REQUESTED',
          actorId: req.user.id,
          ticketId,
          details: {
            accessLevel,
            ttlMinutes,
            reason,
          },
        });
      });

      const createdRow = await fetchRequestById(requestId);
      return res.status(201).json({
        request: formatRequestRow(createdRow, false),
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * POST /api/requests/:id/approve
 * Step 2 & 3: Admin approves ticket, blocks self-approval, mints temp Postgres role,
 * encrypts password in Redis for single-use reveal, and schedules ZSET expiry.
 */
router.post(
  '/:id/approve',
  requireRole(ROLES.ADMIN),
  sensitiveActionRateLimiter,
  validate({ params: requestIdParamSchema }),
  async (req, res, next) => {
    const { id } = req.validated.params;
    let provisioned = null;
    let leaseRegistered = false;
    let committed = false;

    try {
      res.setHeader('Cache-Control', 'no-store');

      await withBrokerTransaction(async (client) => {
        const { rows } = await client.query(
          `
          SELECT id, developer_id, ticket_id, access_level, ttl_minutes, status
          FROM access_requests
          WHERE id = $1
          FOR UPDATE;
          `,
          [id]
        );

        if (rows.length === 0) {
          throw createHttpError(404, 'Access request not found.');
        }

        const requestRow = rows[0];
        if (requestRow.status !== 'PENDING') {
          throw createHttpError(
            409,
            `Cannot approve request in status ${requestRow.status}.`
          );
        }

        if (requestRow.developer_id === req.user.id) {
          throw createHttpError(
            403,
            'Separation of duties: you cannot approve your own request.'
          );
        }

        // Mint temporary least-privilege login on target PostgreSQL database
        provisioned = await createEphemeralUser({
          ttlMinutes: Number(requestRow.ttl_minutes),
          accessLevel: requestRow.access_level,
        });

        // Encrypt & store one-time password + ZSET deadline in Redis
        await registerActiveLease(
          id,
          provisioned.password,
          provisioned.expiresAt
        );
        leaseRegistered = true;

        const approvedAt = new Date();
        await client.query(
          `
          UPDATE access_requests
          SET status = 'ACTIVE',
              approver_id = $2,
              approved_at = $3,
              db_username = $4,
              expires_at = $5,
              updated_at = $3
          WHERE id = $1;
          `,
          [id, req.user.id, approvedAt, provisioned.username, provisioned.expiresAt]
        );

        await appendAuditEvent(client, {
          requestId: id,
          eventType: 'APPROVED',
          actorId: req.user.id,
          ticketId: requestRow.ticket_id,
          details: {
            developerId: requestRow.developer_id,
            accessLevel: requestRow.access_level,
            ttlMinutes: Number(requestRow.ttl_minutes),
            dbUsername: provisioned.username,
            expiresAt: provisioned.expiresAt.toISOString(),
          },
        });
      });

      committed = true;

      const updatedRow = await fetchRequestById(id);
      return res.status(200).json({
        request: formatRequestRow(updatedRow, true),
      });
    } catch (err) {
      // Compensating cleanup if provisioning/Redis succeeded before Broker DB commit
      if (!committed) {
        if (leaseRegistered) {
          await clearLease(id).catch((cleanupErr) => {
            console.error(
              `[requests] Failed clearing Redis lease after approval failure (${id}):`,
              cleanupErr.message
            );
          });
        }
        if (provisioned?.username) {
          await revokeEphemeralUser(provisioned.username).catch((cleanupErr) => {
            console.error(
              `[requests] Failed rolling back target DB role ${provisioned.username}:`,
              cleanupErr.message
            );
          });
        }
      }
      return next(err);
    } finally {
      if (provisioned) {
        provisioned.password = null;
      }
    }
  }
);

/**
 * POST /api/requests/:id/reject
 * Admin rejects a PENDING ticket request (no DB login is created).
 */
router.post(
  '/:id/reject',
  requireRole(ROLES.ADMIN),
  sensitiveActionRateLimiter,
  validate({ params: requestIdParamSchema, body: rejectRequestSchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');

      const { id } = req.validated.params;
      const { reason } = req.validated.body;

      await withBrokerTransaction(async (client) => {
        const { rows } = await client.query(
          `
          SELECT id, ticket_id, status
          FROM access_requests
          WHERE id = $1
          FOR UPDATE;
          `,
          [id]
        );

        if (rows.length === 0) {
          throw createHttpError(404, 'Access request not found.');
        }

        const requestRow = rows[0];
        if (requestRow.status !== 'PENDING') {
          throw createHttpError(
            409,
            `Cannot reject request in status ${requestRow.status}.`
          );
        }

        const rejectedAt = new Date();
        await client.query(
          `
          UPDATE access_requests
          SET status = 'REJECTED',
              rejected_by = $2,
              rejected_at = $3,
              rejection_reason = $4,
              updated_at = $3
          WHERE id = $1;
          `,
          [id, req.user.id, rejectedAt, reason || null]
        );

        await appendAuditEvent(client, {
          requestId: id,
          eventType: 'REJECTED',
          actorId: req.user.id,
          ticketId: requestRow.ticket_id,
          details: {
            reason: reason || 'Rejected by admin',
          },
        });
      });

      const updatedRow = await fetchRequestById(id);
      return res.status(200).json({
        request: formatRequestRow(updatedRow, false),
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * POST /api/requests/:id/reveal
 * Step 3 (Burn-after-reading): atomically retrieves and deletes the encrypted password
 * from Redis so only the requester sees it once.
 */
router.post(
  '/:id/reveal',
  sensitiveActionRateLimiter,
  validate({ params: requestIdParamSchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      const { id } = req.validated.params;

      const revealed = await withBrokerTransaction(async (client) => {
        const { rows } = await client.query(
          `
          SELECT
            id,
            developer_id,
            ticket_id,
            access_level,
            db_username,
            status,
            credential_revealed_at,
            expires_at
          FROM access_requests
          WHERE id = $1
          FOR UPDATE;
          `,
          [id]
        );

        if (rows.length === 0) {
          throw createHttpError(404, 'Access request not found.');
        }

        const requestRow = rows[0];
        if (requestRow.developer_id !== req.user.id) {
          throw createHttpError(
            403,
            'Forbidden: only the requester can reveal this credential.'
          );
        }

        if (requestRow.status === 'PENDING' || requestRow.status === 'REJECTED') {
          throw createHttpError(
            409,
            `Credential is unavailable for request in status ${requestRow.status}.`
          );
        }

        if (requestRow.status !== 'ACTIVE') {
          throw createHttpError(
            410,
            `This credential has already been ${requestRow.status.toLowerCase()}.`
          );
        }

        if (
          !requestRow.expires_at ||
          new Date(requestRow.expires_at).getTime() <= Date.now()
        ) {
          throw createHttpError(410, 'This access lease has expired.');
        }

        if (requestRow.credential_revealed_at !== null) {
          throw createHttpError(
            410,
            'Credential was already revealed once and permanently removed.'
          );
        }

        // Atomic Redis GET + DEL
        const password = await consumeOneTimeSecret(id);
        if (!password) {
          throw createHttpError(
            410,
            'Credential is no longer available (already revealed or expired).'
          );
        }

        const revealedAt = new Date();
        await client.query(
          `
          UPDATE access_requests
          SET credential_revealed_at = $2,
              updated_at = $2
          WHERE id = $1;
          `,
          [id, revealedAt]
        );

        await appendAuditEvent(client, {
          requestId: id,
          eventType: 'CREDENTIAL_REVEALED',
          actorId: req.user.id,
          ticketId: requestRow.ticket_id,
          details: {
            dbUsername: requestRow.db_username,
            revealedAt: revealedAt.toISOString(),
          },
        });

        return {
          requestId: id,
          ticketId: requestRow.ticket_id,
          accessLevel: requestRow.access_level,
          username: requestRow.db_username,
          password,
          expiresAt: new Date(requestRow.expires_at).toISOString(),
        };
      });

      const connection = {
        host: env.TARGET_DB_PUBLIC_HOST,
        port: env.TARGET_DB_PUBLIC_PORT,
        database: env.TARGET_DB_NAME,
        username: revealed.username,
        password: revealed.password,
        connectionUri: buildPostgresUri({
          host: env.TARGET_DB_PUBLIC_HOST,
          port: env.TARGET_DB_PUBLIC_PORT,
          database: env.TARGET_DB_NAME,
          username: revealed.username,
          password: revealed.password,
        }),
      };

      return res.status(200).json({
        requestId: revealed.requestId,
        ticketId: revealed.ticketId,
        accessLevel: revealed.accessLevel,
        expiresAt: revealed.expiresAt,
        connection,
        warning:
          'This password is shown once and has been permanently deleted from Redis.',
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * POST /api/requests/:id/revoke
 * Step 5 (Kill-switch): Requester clicks "Done" or Admin clicks "Revoke".
 * Immediately terminates active DB sessions, drops the role, and logs revocation.
 */
router.post(
  '/:id/revoke',
  sensitiveActionRateLimiter,
  validate({ params: requestIdParamSchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');

      const { id } = req.validated.params;
      const existing = await fetchRequestById(id);

      if (!existing) {
        return res.status(404).json({ error: 'Access request not found.' });
      }

      if (
        req.user.role !== ROLES.ADMIN &&
        existing.developer_id !== req.user.id
      ) {
        return res.status(403).json({
          error: 'Forbidden: only an admin or the requester can revoke this lease.',
        });
      }

      if (existing.status !== 'ACTIVE') {
        return res.status(409).json({
          error: `Cannot revoke request in status ${existing.status}.`,
          status: existing.status,
        });
      }

      const reason =
        existing.developer_id === req.user.id
          ? 'Developer clicked Done (early release)'
          : 'Revoked by admin';

      const result = await revokeLease({
        requestId: id,
        actorId: req.user.id,
        nextStatus: 'REVOKED',
        reason,
      });

      if (result.status && result.status !== 'REVOKED') {
        return res.status(409).json({
          error: `Request transitioned to status ${result.status}.`,
          status: result.status,
        });
      }

      return res.status(200).json({
        requestId: id,
        status: result.status ?? 'REVOKED',
        dbUsername: result.dbUsername,
        terminatedSessions: result.terminatedSessions,
        updated: result.updated,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;