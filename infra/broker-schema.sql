CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) <= 254),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) > 0),
  role TEXT NOT NULL CHECK (role IN ('DEVELOPER', 'ADMIN')),
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS access_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  developer_id UUID NOT NULL REFERENCES users (id),
  ticket_id TEXT NOT NULL CHECK (ticket_id ~ '^[A-Z]{2,10}-[0-9]{1,8}$'),
  access_level TEXT NOT NULL DEFAULT 'READ_ONLY' CHECK (access_level IN ('READ_ONLY')),
  ttl_minutes INTEGER NOT NULL CHECK (ttl_minutes BETWEEN 1 AND 240),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'REJECTED', 'REVOKED', 'EXPIRED')),
  approver_id UUID REFERENCES users (id),
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES users (id),
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 300),
  db_username TEXT UNIQUE CHECK (db_username IS NULL OR db_username ~ '^jit_dev_[a-f0-9]{8}$'),
  credential_revealed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_no_self_approval CHECK (approver_id IS NULL OR approver_id <> developer_id),
  CONSTRAINT chk_active_fields CHECK (
    status <> 'ACTIVE' OR (
      approver_id IS NOT NULL
      AND approved_at IS NOT NULL
      AND db_username IS NOT NULL
      AND expires_at IS NOT NULL
    )
  ),
  CONSTRAINT chk_rejected_fields CHECK (
    status <> 'REJECTED' OR (
      rejected_by IS NOT NULL
      AND rejected_at IS NOT NULL
    )
  ),
  CONSTRAINT chk_revoked_or_expired_fields CHECK (
    status NOT IN ('REVOKED', 'EXPIRED') OR (
      revoked_at IS NOT NULL
      AND revoked_by IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS audit_log (
  seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES access_requests (id),
  event_type TEXT NOT NULL CHECK (event_type IN ('REQUESTED', 'APPROVED', 'REJECTED', 'CREDENTIAL_REVEALED', 'REVOKED', 'EXPIRED')),
  actor_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL CHECK (ticket_id ~ '^[A-Z]{2,10}-[0-9]{1,8}$'),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash TEXT NOT NULL UNIQUE CHECK (prev_hash = 'GENESIS' OR prev_hash ~ '^[0-9a-f]{64}$'),
  event_hash TEXT NOT NULL UNIQUE CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_requests_developer_created
  ON access_requests (developer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_access_requests_status_created
  ON access_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_access_requests_ticket_id
  ON access_requests (ticket_id);

CREATE INDEX IF NOT EXISTS idx_access_requests_active_expires
  ON access_requests (expires_at ASC)
  WHERE status = 'ACTIVE' AND expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_log_ticket_seq
  ON audit_log (ticket_id, seq DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_request_seq
  ON audit_log (request_id, seq DESC);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only; % operations are prohibited', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_log_no_update_delete ON audit_log;
CREATE TRIGGER trg_audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_audit_log_no_truncate ON audit_log;
CREATE TRIGGER trg_audit_log_no_truncate
  BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_audit_log_mutation();