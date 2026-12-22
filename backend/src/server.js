import { env } from './config/env.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { verifyBrokerDbConnection, closeBrokerDb } from './config/db.js';
import { verifyRedisConnection, closeRedis } from './config/redis.js';
import authRoutes from './routes/auth.js';
import requestRoutes from './routes/requests.js';
import auditRoutes from './routes/audit.js';
import {
  reconcileActiveLeases,
  startReaper,
  stopReaper,
} from './worker/reaper.js';

const app = express();
const allowedOrigin = new URL(env.FRONTEND_ORIGIN).origin;

app.disable('x-powered-by');

// Enable only when running behind a trusted reverse proxy (e.g., Nginx / load balancer)
if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Security headers
app.use(helmet());

// Strict CORS scoped to the configured React dashboard origin
app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin/non-browser clients (curl, health checks) and the configured frontend
      if (!origin || origin === allowedOrigin) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: [
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
    ],
    credentials: false,
    maxAge: 600,
  })
);

// Tight JSON body size limit to guard against oversized payloads
app.use(express.json({ limit: '16kb' }));

/**
 * GET /api/health
 * Reports readiness of the Broker DB and Redis without exposing internal error details.
 */
app.get('/api/health', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const [dbResult, redisResult] = await Promise.allSettled([
    verifyBrokerDbConnection(),
    verifyRedisConnection(),
  ]);

  const brokerDbUp = dbResult.status === 'fulfilled';
  const redisUp = redisResult.status === 'fulfilled';

  if (!brokerDbUp) {
    console.error('[health] Broker DB check failed:', dbResult.reason?.message);
  }
  if (!redisUp) {
    console.error('[health] Redis check failed:', redisResult.reason?.message);
  }

  const healthy = brokerDbUp && redisUp;
  return res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    services: {
      brokerDb: brokerDbUp ? 'up' : 'down',
      redis: redisUp ? 'up' : 'down',
    },
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/audit', auditRoutes);

// Express 5 compatible 404 handler (avoids '*' wildcard PathError)
app.use((_req, res) => {
  return res.status(404).json({ error: 'Route not found.' });
});

// Centralized error handler: sanitizes internal errors and hides stack traces from clients
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }

  if (
    err?.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && err?.status === 400 && 'body' in err)
  ) {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  if (err?.code === '22P02') {
    return res.status(400).json({ error: 'Invalid input syntax.' });
  }

  const statusCode = Number.isInteger(err?.statusCode)
    ? err.statusCode
    : Number.isInteger(err?.status)
      ? err.status
      : 500;

  if (statusCode >= 400 && statusCode < 500) {
    return res.status(statusCode).json({
      error: err.message || 'Request could not be processed.',
    });
  }

  console.error(`[server] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
  return res.status(500).json({ error: 'Internal server error.' });
});

let server = null;
let isShuttingDown = false;

function closeHttpServer() {
  if (!server || !server.listening) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    server.close((err) => {
      if (err) return reject(err);
      return resolve();
    });
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
  });
}

async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`\n[server] Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[server] Forced shutdown after timeout.');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    await closeHttpServer();
    await stopReaper();
    await closeRedis();
    await closeBrokerDb();
    clearTimeout(forceExitTimer);
    console.log('[server] Shutdown complete.');
    process.exit(exitCode);
  } catch (err) {
    console.error('[server] Error during graceful shutdown:', err.message);
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
}

async function bootstrap() {
  try {
    // 1. Verify backing services before accepting traffic
    await verifyBrokerDbConnection();
    console.log('[db:broker] Connected and verified');

    await verifyRedisConnection();

    // 2. Reconcile any leases that expired or remained active across restarts
    await reconcileActiveLeases();

    // 3. Bind HTTP server before starting background polling
    await new Promise((resolve, reject) => {
      const httpServer = app.listen(env.PORT, () => {
        httpServer.off('error', reject);
        server = httpServer;
        resolve();
      });
      httpServer.once('error', reject);
    });

    server.on('error', (err) => {
      console.error('[server] Runtime server error:', err.message);
    });

    // 4. Start the Redis ZSET expiry reaper
    startReaper();

    console.log(
      `[server] JIT Secret Broker API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`
    );
  } catch (err) {
    console.error('[server] Startup failed:', err.message);
    await closeRedis().catch(() => {});
    await closeBrokerDb().catch(() => {});
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT', 0);
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});
process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
  void shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err);
  void shutdown('uncaughtException', 1);
});

void bootstrap();