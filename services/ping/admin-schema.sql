-- Wrong sign-in guesses for the admin dashboard (src/admin.ts). One row per
-- wrong guess: a keyed hash of the caller's address, never the address, and
-- when it happened (ms since epoch). Rows older than 15 minutes are deleted as
-- new ones arrive. Separate from `pings`, which this never touches.
CREATE TABLE IF NOT EXISTS admin_attempts (
  ip_hash TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_attempts_by_ip ON admin_attempts (ip_hash, at);
