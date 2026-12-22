import { z } from 'zod';
import { env } from '../config/env.js';
import { ALLOWED_ACCESS_LEVELS } from '../services/provisioner.js';

export const TICKET_ID_RE = /^[A-Z]{2,10}-\d{1,8}$/;
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REQUEST_STATUSES = Object.freeze([
  'PENDING',
  'ACTIVE',
  'REJECTED',
  'REVOKED',
  'EXPIRED',
]);

const emptyToUndefined = (val) => {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string' && val.trim() === '') return undefined;
  return val;
};

const normalizeTicketId = (val) =>
  typeof val === 'string' ? val.trim().toUpperCase() : val;

const normalizeEmail = (val) =>
  typeof val === 'string' ? val.trim().toLowerCase() : val;

const normalizeText = (val) => (typeof val === 'string' ? val.trim() : val);

// --- Reusable Zod Schemas ---

export const loginSchema = z
  .object({
    email: z.preprocess(
      normalizeEmail,
      z.string().email('Valid email address is required').max(254)
    ),
    password: z
      .string()
      .min(1, 'Password is required')
      .max(128, 'Password is too long'),
  })
  .strict();

export const createRequestSchema = z
  .object({
    ticketId: z.preprocess(
      normalizeTicketId,
      z
        .string()
        .regex(
          TICKET_ID_RE,
          'Ticket ID must follow a format like INC-4092 (2-10 uppercase letters, hyphen, 1-8 digits)'
        )
    ),
    accessLevel: z.preprocess(
      emptyToUndefined,
      z.enum([...ALLOWED_ACCESS_LEVELS]).default('READ_ONLY')
    ),
    ttlMinutes: z.preprocess(
      emptyToUndefined,
      z.coerce
        .number()
        .int('Duration must be a whole number of minutes')
        .min(1, 'Minimum duration is 1 minute')
        .max(
          env.MAX_TTL_MINUTES,
          `Maximum allowed duration is ${env.MAX_TTL_MINUTES} minutes`
        )
        .default(15)
    ),
    reason: z.preprocess(
      (val) => (typeof val === 'string' ? val.trim() : val),
      z.string().max(300, 'Reason cannot exceed 300 characters').default('')
    ),
  })
  .strict();

export const requestIdParamSchema = z
  .object({
    id: z.string().regex(UUID_RE, 'Invalid request ID format (expected UUID)'),
  })
  .strict();

export const rejectRequestSchema = z
  .object({
    reason: z.preprocess(
      normalizeText,
      z.string().max(300, 'Rejection reason cannot exceed 300 characters').default('')
    ),
  })
  .strict();

export const listRequestsQuerySchema = z.object({
  status: z.preprocess(
    (val) => {
      const cleaned = emptyToUndefined(val);
      return typeof cleaned === 'string' ? cleaned.trim().toUpperCase() : cleaned;
    },
    z.enum([...REQUEST_STATUSES]).optional()
  ),
  ticketId: z.preprocess(
    (val) => {
      const cleaned = emptyToUndefined(val);
      return cleaned === undefined ? undefined : normalizeTicketId(cleaned);
    },
    z.string().regex(TICKET_ID_RE, 'Invalid ticketId filter').optional()
  ),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(100).default(50)
  ),
  offset: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).default(0)
  ),
});

export const listAuditQuerySchema = z.object({
  ticketId: z.preprocess(
    (val) => {
      const cleaned = emptyToUndefined(val);
      return cleaned === undefined ? undefined : normalizeTicketId(cleaned);
    },
    z.string().regex(TICKET_ID_RE, 'Invalid ticketId filter').optional()
  ),
  requestId: z.preprocess(
    emptyToUndefined,
    z.string().regex(UUID_RE, 'Invalid requestId filter (expected UUID)').optional()
  ),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(200).default(50)
  ),
  offset: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).default(0)
  ),
});

// --- Express 5 Safe Validation Middleware ---

function formatZodIssues(target, issues) {
  return issues.map((issue) => ({
    location: target,
    field: issue.path.join('.') || target,
    message: issue.message,
  }));
}

/**
 * Validates any combination of req.body, req.params, and req.query.
 * Stores sanitized outputs on req.validated without mutating Express 5's read-only req.query getter.
 */
export function validate(schemas) {
  const targets = ['params', 'query', 'body'].filter((key) => Boolean(schemas[key]));

  if (targets.length === 0) {
    throw new Error('validate() middleware requires at least one schema (params, query, or body)');
  }

  return (req, res, next) => {
    const errors = [];
    const validated = { ...(req.validated ?? {}) };

    for (const target of targets) {
      const rawInput = req[target] ?? {};
      const parsed = schemas[target].safeParse(rawInput);

      if (!parsed.success) {
        errors.push(...formatZodIssues(target, parsed.error.issues));
      } else {
        validated[target] = parsed.data;
        if (target === 'body') {
          req.body = parsed.data;
        }
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors,
      });
    }

    req.validated = validated;
    return next();
  };
}