-- Full schema for moving off Firebase. Mirrors the Firestore collections:
-- each row keeps the original document in `data` (jsonb), plus columns for
-- the fields that are queried or updated on their own.
-- IF NOT EXISTS: site_content and journals were created by hand during the
-- About/Stories trial.

CREATE TABLE IF NOT EXISTS site_content (
  locale     text PRIMARY KEY,                -- en / id / zh
  data       jsonb NOT NULL,
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS journals (
  id           text PRIMARY KEY,              -- Firestore doc id
  slug         text UNIQUE,
  status       text NOT NULL,                 -- draft / published / archived
  published_at timestamptz,
  data         jsonb NOT NULL,
  updated_at   timestamptz DEFAULT now()
);
ALTER TABLE journals ADD COLUMN IF NOT EXISTS views integer NOT NULL DEFAULT 0;
ALTER TABLE journals ADD COLUMN IF NOT EXISTS created_at timestamptz;
CREATE INDEX IF NOT EXISTS journals_published_idx ON journals (status, published_at DESC);

CREATE TABLE IF NOT EXISTS market_updates (
  id           text PRIMARY KEY,
  category_key text NOT NULL,
  sort_order   integer NOT NULL DEFAULT 0,
  data         jsonb NOT NULL,
  created_at   timestamptz,
  updated_at   timestamptz DEFAULT now()
);

-- One row per settings document: 'market' (reportYear), 'contact' (notifyTo).
CREATE TABLE IF NOT EXISTS settings (
  key        text PRIMARY KEY,
  data       jsonb NOT NULL,
  updated_at timestamptz DEFAULT now()
);

-- Admin accounts (was the Firestore whitelist + Firebase Auth).
CREATE TABLE IF NOT EXISTS admin_users (
  email                text PRIMARY KEY,        -- lowercase
  role                 text NOT NULL,           -- super_admin / admin / article_manager / market_manager
  password_hash        text,                    -- null until a password is set
  must_change_password boolean NOT NULL DEFAULT true,
  created_at           timestamptz DEFAULT now(),
  updated_at           timestamptz DEFAULT now(),
  last_login_at        timestamptz
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash text PRIMARY KEY,                  -- sha256 of the cookie token
  email      text NOT NULL REFERENCES admin_users(email) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contact_submissions (
  id         text PRIMARY KEY,
  data       jsonb NOT NULL,
  created_at timestamptz DEFAULT now()
);
