import format from 'pg-format';
import { env } from '../config/env.js';
import { withTargetClient } from '../config/db.js';
import {
  generateEphemeralUsername,
  generateEphemeralPassword,
} from './crypto.js';

export const USERNAME_RE = /^jit_dev_[a-f0-9]{8}$/;

const ALLOWED_ACCESS_ROLES = Object.freeze({
  READ_ONLY: 'jit_readonly',
});

export const ALLOWED_ACCESS_LEVELS = Object.freeze(
  Object.keys(ALLOWED_ACCESS_ROLES)
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assertValidUsername(username) {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    throw new Error(`Invalid JIT PostgreSQL username: ${String(username)}`);
  }
}

export async function createEphemeralUser({
  ttlMinutes,
  accessLevel = 'READ_ONLY',
}) {
  if (!Object.hasOwn(ALLOWED_ACCESS_ROLES, accessLevel)) {
    throw new Error(`Unsupported access level: ${String(accessLevel)}`);
  }

  if (
    !Number.isInteger(ttlMinutes) ||
    ttlMinutes < 1 ||
    ttlMinutes > env.MAX_TTL_MINUTES
  ) {
    throw new Error(
      `ttlMinutes must be an integer between 1 and ${env.MAX_TTL_MINUTES}`
    );
  }

  const baseRole = ALLOWED_ACCESS_ROLES[accessLevel];
  const password = generateEphemeralPassword();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  return withTargetClient(async (client) => {
    const roleCheck = await client.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1;',
      [baseRole]
    );
    if (roleCheck.rowCount === 0) {
      throw new Error(
        `Base role "${baseRole}" does not exist on target DB. Run infra/target-init.sql first.`
      );
    }

    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const username = generateEphemeralUsername();
      assertValidUsername(username);

      try {
        await client.query('BEGIN');

        await client.query(
          format(
            'CREATE ROLE %I LOGIN PASSWORD %L CONNECTION LIMIT 5 VALID UNTIL %L IN ROLE %I;',
            username,
            password,
            expiresAt.toISOString(),
            baseRole
          )
        );

        if (accessLevel === 'READ_ONLY') {
          await client.query(
            format(
              'ALTER ROLE %I SET default_transaction_read_only = on;',
              username
            )
          );
        }

        await client.query(
          format("ALTER ROLE %I SET statement_timeout = '30s';", username)
        );

        await client.query('COMMIT');

        return {
          username,
          password,
          expiresAt,
          accessLevel,
        };
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr) {
          console.error('[provisioner] Rollback failed:', rollbackErr.message);
        }

        if (err.code === '42710' && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }

    throw new Error('Failed to generate a unique ephemeral PostgreSQL username');
  });
}

export async function revokeEphemeralUser(username) {
  assertValidUsername(username);

  return withTargetClient(async (client) => {
    const existsRes = await client.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1;',
      [username]
    );
    if (existsRes.rowCount === 0) {
      return { existed: false, terminatedSessions: 0 };
    }

    await client.query(format('ALTER ROLE %I NOLOGIN;', username));

    const killRes = await client.query(
      `
      SELECT COUNT(*)::int AS terminated
      FROM (
        SELECT pg_terminate_backend(pid) AS ok
        FROM pg_stat_activity
        WHERE usename = $1
          AND pid <> pg_backend_pid()
      ) AS killed
      WHERE killed.ok IS TRUE;
      `,
      [username]
    );
    const terminatedSessions = killRes.rows[0]?.terminated ?? 0;

    if (terminatedSessions > 0) {
      for (let i = 0; i < 5; i += 1) {
        const activeRes = await client.query(
          `
          SELECT COUNT(*)::int AS remaining
          FROM pg_stat_activity
          WHERE usename = $1
            AND pid <> pg_backend_pid();
          `,
          [username]
        );
        if ((activeRes.rows[0]?.remaining ?? 0) === 0) {
          break;
        }
        await sleep(100);
      }
    }

    const roleMetaRes = await client.query(
      'SELECT current_user AS role_name, rolsuper FROM pg_roles WHERE rolname = current_user;'
    );
    const currentRoleName = roleMetaRes.rows[0]?.role_name;
    const isSuperuser = Boolean(roleMetaRes.rows[0]?.rolsuper);

    if (!isSuperuser && currentRoleName) {
      await client.query(
        format(
          'GRANT %I TO %I WITH INHERIT TRUE, SET TRUE;',
          username,
          currentRoleName
        )
      );
    }

    await client.query(format('DROP OWNED BY %I;', username));
    await client.query(format('DROP ROLE IF EXISTS %I;', username));

    return { existed: true, terminatedSessions };
  });
}