-- HAWWA platform schema v1
-- Business records are stored as JSON documents, one row per record, grouped by collection
-- (leads, plans, sessions, payments, vendors ...). See docs/DATA-MODEL.md for every collection and field.
CREATE TABLE IF NOT EXISTS records (
  collection  text        NOT NULL,
  id          text        NOT NULL,
  seq         bigserial,
  data        jsonb       NOT NULL,
  version     integer     NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text,
  PRIMARY KEY (collection, id)
);
CREATE INDEX IF NOT EXISTS records_collection_seq ON records (collection, seq);
CREATE INDEX IF NOT EXISTS records_lead_idx ON records ((data->>'leadId')) WHERE collection IN ('plans','payments');
CREATE INDEX IF NOT EXISTS records_plan_idx ON records ((data->>'planId')) WHERE collection IN ('sessions','payments','vendorPays');

CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  email         text        NOT NULL,
  name          text        NOT NULL,
  role          text        NOT NULL,
  password_hash text        NOT NULL,
  links         jsonb       NOT NULL DEFAULT '{}'::jsonb,   -- {vendorId, affiliateId, leadId}
  active        boolean     NOT NULL DEFAULT true,
  token_version integer     NOT NULL DEFAULT 1,             -- bump to sign a user out everywhere
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users (lower(email));

CREATE TABLE IF NOT EXISTS settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  user_id    integer,
  user_name  text,
  action     text NOT NULL,          -- command name, 'sync', 'login', ...
  collection text,
  record_id  text,
  before     jsonb,
  after      jsonb,
  ip         text
);
CREATE INDEX IF NOT EXISTS audit_at_idx ON audit_log (at DESC);
CREATE INDEX IF NOT EXISTS audit_record_idx ON audit_log (collection, record_id);
