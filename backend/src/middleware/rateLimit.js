import { redis } from '../config/redis.js';

// Atomic fixed-window counter: increments the key and guarantees a TTL is always set
// (even if a previous command was interrupted before expiry could be applied).
const RATE_LIMIT_LUA = `
  local current = redis.call('INCR', KEYS[1])
  local pttl = redis.call('PTTL', KEYS[1])
  if current == 1 or pttl < 0 then
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
    pttl = tonumber(ARGV[1])
  end
  return { current, pttl }
`;

function getClientIp(req) {
  const raw = req.ip || req.socket?.remoteAddress || 'unknown';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

function defaultKeyGenerator(req) {
  if (req.user?.id) {
    return `user:${req.user.id}`;
  }
  return `ip:${getClientIp(req)}`;
}

/**
 * Factory for Redis-backed rate-limiting middleware.
 */
export function createRateLimiter({
  prefix,
  windowMs,
  max,
  keyGenerator = defaultKeyGenerator,
  message = 'Too many requests. Please try again later.',
  failClosed = true,
}) {
  if (typeof prefix !== 'string' || prefix.trim() === '') {
    throw new Error('Rate limiter requires a non-empty prefix');
  }
  if (!Number.isInteger(windowMs) || windowMs < 1000) {
    throw new Error('Rate limiter windowMs must be an integer >= 1000');
  }
  if (!Number.isInteger(max) || max < 1) {
    throw new Error('Rate limiter max must be an integer >= 1');
  }

  return async function rateLimitMiddleware(req, res, next) {
    const identifier = String(keyGenerator(req)).replaceAll(/\s+/g, '');
    const redisKey = `jit:rl:${prefix}:${identifier}`;

    try {
      const [rawCount, rawPttl] = await redis.eval(
        RATE_LIMIT_LUA,
        1,
        redisKey,
        windowMs
      );

      const count = Number(rawCount);
      const pttlMs = Math.max(0, Number(rawPttl));
      const resetSeconds = Math.max(1, Math.ceil(pttlMs / 1000));
      const remaining = Math.max(0, max - count);

      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(resetSeconds));

      if (count > max) {
        res.setHeader('Retry-After', String(resetSeconds));
        return res.status(429).json({
          error: message,
          retryAfterSeconds: resetSeconds,
        });
      }

      return next();
    } catch (err) {
      console.error(`[rateLimit:${prefix}] Redis error:`, err.message);

      if (failClosed) {
        return res.status(503).json({
          error: 'Security rate-limit service temporarily unavailable.',
        });
      }

      return next();
    }
  };
}

// Strict IP-based throttle for login attempts (anti brute-force)
export const authRateLimiter = createRateLimiter({
  prefix: 'auth',
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `ip:${getClientIp(req)}`,
  message: 'Too many login attempts. Please wait before trying again.',
  failClosed: true,
});

// Tight throttle for credential minting, one-time reveal, and kill-switch revocations
export const sensitiveActionRateLimiter = createRateLimiter({
  prefix: 'sensitive',
  windowMs: 60 * 1000,
  max: 20,
  message: 'Too many sensitive security actions. Slow down and retry shortly.',
  failClosed: true,
});

// General authenticated/IP API throttle
export const apiRateLimiter = createRateLimiter({
  prefix: 'api',
  windowMs: 60 * 1000,
  max: 120,
  failClosed: false,
});