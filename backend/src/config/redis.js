import Redis from 'ioredis';
import { env } from './env.js';

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  retryStrategy(times) {
    // Exponential backoff capped at 3 seconds so brief network blips recover cleanly
    return Math.min(times * 200, 3_000);
  },
});

// Prevent unhandled 'error' events from crashing Node.js if Redis is momentarily down
redis.on('error', (err) => {
  console.error('[redis] Connection error:', err.message);
});

redis.on('ready', () => {
  console.log('[redis] Connected and ready');
});

export async function verifyRedisConnection() {
  const response = await redis.ping();
  if (response !== 'PONG') {
    throw new Error(`Unexpected Redis PING response: ${response}`);
  }
}

export async function closeRedis() {
  if (redis.status === 'end') return;
  try {
    await redis.quit();
  } catch (err) {
    console.error('[redis] Graceful quit failed, forcing disconnect:', err.message);
    redis.disconnect();
  }
}