DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jit_readonly') THEN
    CREATE ROLE jit_readonly
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS merchants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact_email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants (id),
  reference_code TEXT NOT NULL UNIQUE,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency CHAR(3) NOT NULL CHECK (char_length(currency) = 3),
  status TEXT NOT NULL CHECK (status IN ('SUCCEEDED', 'PENDING', 'FAILED', 'REFUNDED')),
  failure_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES transactions (id),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'PROCESSED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS provider_secrets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants (id),
  provider_name TEXT NOT NULL,
  webhook_secret_ref TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_merchant_id ON transactions (merchant_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions (status);
CREATE INDEX IF NOT EXISTS idx_refunds_transaction_id ON refunds (transaction_id);

INSERT INTO merchants (id, merchant_code, name, contact_email, status, created_at)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'MRC-101', 'Kaveri Electronics', 'ops@kaveri.example.com', 'ACTIVE', '2026-12-01T08:00:00Z'),
  ('11111111-1111-4111-8111-111111111102', 'MRC-102', 'Deccan Roasters', 'billing@deccan.example.com', 'ACTIVE', '2026-12-05T10:30:00Z'),
  ('11111111-1111-4111-8111-111111111103', 'MRC-103', 'Northstar Books', 'finance@northstar.example.com', 'SUSPENDED', '2026-12-10T14:15:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO transactions (id, merchant_id, reference_code, amount_cents, currency, status, failure_code, created_at, updated_at)
VALUES
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'TXN-4091', 49900, 'INR', 'SUCCEEDED', NULL, '2026-12-20T09:12:00Z', '2026-12-20T09:12:05Z'),
  ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111101', 'TXN-4092', 129900, 'INR', 'FAILED', 'GATEWAY_TIMEOUT', '2026-12-22T15:40:00Z', '2026-12-22T15:40:32Z'),
  ('22222222-2222-4222-8222-222222222203', '11111111-1111-4111-8111-111111111102', 'TXN-4093', 85000, 'INR', 'PENDING', NULL, '2026-12-23T06:05:00Z', '2026-12-23T06:05:00Z'),
  ('22222222-2222-4222-8222-222222222204', '11111111-1111-4111-8111-111111111102', 'TXN-4094', 24000, 'USD', 'REFUNDED', NULL, '2026-12-19T11:20:00Z', '2026-12-21T16:45:00Z'),
  ('22222222-2222-4222-8222-222222222205', '11111111-1111-4111-8111-111111111103', 'TXN-4095', 15000, 'INR', 'FAILED', 'MERCHANT_SUSPENDED', '2026-12-21T18:55:00Z', '2026-12-21T18:55:02Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO refunds (id, transaction_id, amount_cents, reason, status, created_at)
VALUES
  ('33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222204', 24000, 'Customer cancelled order', 'PROCESSED', '2026-12-21T16:45:00Z'),
  ('33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222202', 129900, 'Duplicate debit check', 'PENDING', '2026-12-22T16:10:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO provider_secrets (id, merchant_id, provider_name, webhook_secret_ref, updated_at)
VALUES
  ('44444444-4444-4444-8444-444444444401', '11111111-1111-4111-8111-111111111101', 'GATEWAY_A', 'placeholder_value_blocked_for_jit_role', '2026-12-15T12:00:00Z'),
  ('44444444-4444-4444-8444-444444444402', '11111111-1111-4111-8111-111111111102', 'GATEWAY_B', 'placeholder_value_blocked_for_jit_role', '2026-12-16T12:00:00Z')
ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM jit_readonly;

DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO jit_readonly', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO jit_readonly;
GRANT SELECT ON TABLE merchants, transactions, refunds TO jit_readonly;
REVOKE ALL ON TABLE provider_secrets FROM PUBLIC, jit_readonly;