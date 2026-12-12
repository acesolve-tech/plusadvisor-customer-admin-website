-- One-time links for setting or resetting an admin password (emailed, or
-- shown to the Super Admin). Only a hash of the token is stored.
CREATE TABLE IF NOT EXISTS admin_password_resets (
  token_hash text PRIMARY KEY,
  email      text NOT NULL REFERENCES admin_users(email) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_sessions_email_idx ON admin_sessions (email);
