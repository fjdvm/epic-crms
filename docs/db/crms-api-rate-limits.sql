-- Rate limiting: one row per key (session, IP or staff AI bucket) and fixed window, counted with one atomic upsert.
-- Run as creoms_writer before deployment. Additive and safe to rerun.
BEGIN;
CREATE TABLE IF NOT EXISTS crms.api_rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL,
  PRIMARY KEY (key, window_start)
);
CREATE INDEX IF NOT EXISTS api_rate_limits_window_start_idx ON crms.api_rate_limits (window_start);
COMMIT;
