import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { brokerPool } from '../config/db.js';
import { authenticate, signAuthToken } from '../middleware/auth.js';
import { authRateLimiter, apiRateLimiter } from '../middleware/rateLimit.js';
import { validate, loginSchema } from '../middleware/validate.js';

const router = Router();

// Lazily generated dummy hash so unknown-email logins still run bcrypt.compare(),
// reducing timing differences that could reveal registered accounts.
let dummyHashPromise = null;

function getDummyPasswordHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = bcrypt
      .hash(crypto.randomBytes(32).toString('hex'), 10)
      .catch((err) => {
        dummyHashPromise = null;
        throw err;
      });
  }
  return dummyHashPromise;
}

/**
 * POST /api/auth/login
 * Authenticates a developer or admin against the Broker DB users table and issues an HS256 JWT.
 */
router.post(
  '/login',
  authRateLimiter,
  validate({ body: loginSchema }),
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');

      const { email, password } = req.validated.body;

      const { rows } = await brokerPool.query(
        `
        SELECT id, email, name, role, password_hash, is_active
        FROM users
        WHERE email = $1
        LIMIT 1;
        `,
        [email]
      );

      const user = rows[0] ?? null;
      const hashToCompare = user?.password_hash ?? (await getDummyPasswordHash());
      const passwordMatches = await bcrypt.compare(password, hashToCompare);

      if (!user || !passwordMatches || !user.is_active) {
        return res.status(401).json({
          error: 'Invalid email or password.',
        });
      }

      const token = signAuthToken({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      });

      return res.status(200).json({
        token,
        expiresIn: env.JWT_EXPIRES_IN,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * GET /api/auth/me
 * Verifies the active Bearer JWT and confirms the user account is still active in the Broker DB.
 */
router.get('/me', authenticate, apiRateLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');

    const { rows } = await brokerPool.query(
      `
      SELECT id, email, name, role, is_active
      FROM users
      WHERE id = $1
      LIMIT 1;
      `,
      [req.user.id]
    );

    const user = rows[0];
    if (!user || !user.is_active) {
      return res.status(401).json({
        error: 'Account is inactive or no longer exists.',
      });
    }

    return res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;