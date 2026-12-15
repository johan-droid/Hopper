-- 0023_operational_alert_state.sql
-- M4-08 (OPS-001): durable state for operational alert delivery.
--
-- Separates ALERT state from application business state (per checkpoint rules):
-- this table only records alert delivery bookkeeping (dedupe/cooldown, retries,
-- delivery health). It contains no tenant data, no secrets, and no log content.
--
-- Reliability properties:
--   * dedupe: one row per alert code (fingerprint) -> repeated occurrences do not
--     re-send inside the cooldown window
--   * delivery failure tracking: consecutive_failures / last_error let failed
--     deliveries be retried and observed via /api/metrics
--   * no recursive alert loops: delivery outcomes are NEVER fed back into the
--     alert evaluator as new alert codes

CREATE TABLE IF NOT EXISTS hopper_alert_state (
  alert_code            TEXT PRIMARY KEY,
  severity              TEXT NOT NULL CHECK (severity IN ('critical', 'warning')),
  first_seen_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sent_at          TIMESTAMPTZ,
  last_status           TEXT CHECK (last_status IN ('delivered', 'failed', 'suppressed', 'not_configured')),
  send_count            INTEGER NOT NULL DEFAULT 0,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  last_error            TEXT
);

CREATE INDEX IF NOT EXISTS idx_hopper_alert_state_last_sent
  ON hopper_alert_state (last_sent_at);

-- Operational, not tenant, data — but follow the repository rule that every new
-- table declares explicit RLS and is reachable only by the runtime role.
ALTER TABLE hopper_alert_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_alert_state FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hopper_alert_state_runtime ON hopper_alert_state;
CREATE POLICY hopper_alert_state_runtime ON hopper_alert_state
  TO hopper_app
  USING (true)
  WITH CHECK (true);

COMMENT ON TABLE hopper_alert_state IS
  'Operational alert delivery state (M4-08): dedupe/cooldown, retry and delivery health. No tenant data or secrets.';
