import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const ROLES = Object.freeze({
  DEVELOPER: 'DEVELOPER',
  ADMIN: 'ADMIN',
});

const VALID_ROLES = new Set(Object.values(ROLES));
const JWT_ISSUER = 'jit-secret-broker';
const JWT_AUDIENCE = 'jit-secret-broker-api';

/**
 * Signs an HS256 JWT containing the authenticated user's identity and role.
 */
export function signAuthToken({ id, email, name, role }) {
  if (!id || !email || !VALID_ROLES.has(role)) {
    throw new Error('Cannot sign JWT: missing or invalid user claims');
  }

  return jwt.sign(
    {
      email,
      name: name ?? email,
      role,
    },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      subject: String(id),
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: env.JWT_EXPIRES_IN,
    }
  );
}

/**
 * Express middleware: verifies the Bearer JWT and attaches an immutable req.user.
 */
export function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authentication required. Provide a Bearer token.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token || token.includes(' ')) {
    return res.status(401).json({
      error: 'Malformed Authorization header.',
    });
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      typeof payload !== 'object' ||
      payload === null ||
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      !VALID_ROLES.has(payload.role)
    ) {
      return res.status(401).json({ error: 'Invalid token claims.' });
    }

    req.user = Object.freeze({
      id: payload.sub,
      email: payload.email,
      name: typeof payload.name === 'string' ? payload.name : payload.email,
      role: payload.role,
    });

    return next();
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Session expired. Please sign in again.',
      });
    }
    return res.status(401).json({
      error: 'Invalid authentication token.',
    });
  }
}

/**
 * Express middleware factory: enforces Role-Based Access Control (RBAC).
 */
export function requireRole(...allowedRoles) {
  if (
    allowedRoles.length === 0 ||
    allowedRoles.some((role) => !VALID_ROLES.has(role))
  ) {
    throw new Error(`Invalid role configuration: ${allowedRoles.join(', ')}`);
  }

  const allowedSet = new Set(allowedRoles);

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    if (!allowedSet.has(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden: insufficient permissions for this action.',
      });
    }

    return next();
  };
}