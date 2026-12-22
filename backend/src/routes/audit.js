import { Router } from 'express';
import { authenticate, requireRole, ROLES } from '../middleware/auth.js';
import {
  apiRateLimiter,
  sensitiveActionRateLimiter,
} from '../middleware/rateLimit.js';
import { validate, listAuditQuerySchema } from '../middleware/validate.js';
import { listAuditEvents, verifyAuditChain } from '../services/audit.js';

const router = Router();

// Restrict all audit endpoints to authenticated admins
router.use(authenticate);
router.use(requireRole(ROLES.ADMIN));

/**
 * GET /api/audit
 * Returns paginated, newest-first audit log entries with optional ticketId / requestId filters.
 */
router.get(
  '/',
  apiRateLimiter,
  validate({ query: listAuditQuerySchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');

      const { ticketId, requestId, limit, offset } = req.validated.query;

      const events = await listAuditEvents({
        limit,
        offset,
        ticketId,
        requestId,
      });

      return res.status(200).json({
        events,
        pagination: {
          limit,
          offset,
          returned: events.length,
        },
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * GET /api/audit/verify
 * Recomputes the SHA-256 hash chain from GENESIS to the latest row to detect tampering.
 * Returns HTTP 200 for both valid and invalid results so the UI can inspect brokenAtSeq and reason.
 */
router.get('/verify', sensitiveActionRateLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');

    const result = await verifyAuditChain();

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;