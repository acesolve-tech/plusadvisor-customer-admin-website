-- Market archive: old market update PDFs moved off the VPS into Firebase
-- Storage (under MARKET_ARCHIVE_PREFIX). Only the list lives here; the files
-- are in Firebase. storage_path is the full object name in the bucket.
CREATE TABLE IF NOT EXISTS market_archive (
  id           text PRIMARY KEY,
  category_key text NOT NULL,
  label        text NOT NULL DEFAULT '',
  storage_path text,                          -- Firebase object name, or null for an external link
  external_url text,                          -- set when the PDF was a link, not an uploaded file
  file_name    text,
  size_bytes   bigint,
  data         jsonb NOT NULL DEFAULT '{}',   -- the market update as it was (translations etc.)
  archived_by  text,
  archived_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS market_archive_category_idx ON market_archive (category_key, archived_at DESC);

-- Activity log: every admin change (and sign-ins, contact form submissions),
-- shown only to Super Admins.
CREATE TABLE IF NOT EXISTS activity_log (
  id      bigserial PRIMARY KEY,
  at      timestamptz NOT NULL DEFAULT now(),
  actor   text,                               -- admin email, or null for a site visitor
  role    text,
  action  text NOT NULL,                      -- e.g. market.create, auth.signin
  summary text NOT NULL,
  details jsonb,
  ip      text
);
CREATE INDEX IF NOT EXISTS activity_log_at_idx ON activity_log (at DESC);
CREATE INDEX IF NOT EXISTS activity_log_actor_idx ON activity_log (actor, at DESC);
