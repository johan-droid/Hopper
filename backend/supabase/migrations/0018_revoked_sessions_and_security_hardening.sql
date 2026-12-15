-- 0018_revoked_sessions_and_security_hardening.sql
-- Server-side JWT session revocation store + automatic expired-token cleanup.
-- Forward-only, idempotent migration. Strictly preserves 0016 RLS and role isolation.

CREATE TABLE IF NOT EXISTS hopper_revoked_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_by_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_hopper_revoked_tokens_expires
  ON hopper_revoked_tokens(expires_at);

ALTER TABLE hopper_revoked_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_revoked_tokens FORCE ROW LEVEL SECURITY;

-- ==============================================================================
-- Extend bounded operational cleanup to also purge expired revoked token entries
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.hopper_prune_operational_records(retention_days INT DEFAULT 90)
RETURNS TABLE(deleted_telemetry BIGINT, deleted_audit BIGINT, deleted_gateway BIGINT) AS $$
DECLARE
  cutoff TIMESTAMPTZ := NOW() - make_interval(days => GREATEST(1, retention_days));
  v_tel BIGINT := 0;
  v_aud BIGINT := 0;
  v_gw BIGINT := 0;
BEGIN
  WITH d_tel AS (
    DELETE FROM system_telemetry_events
    WHERE ctid IN (
      SELECT ctid FROM system_telemetry_events WHERE created_at < cutoff LIMIT 2000
    )
    RETURNING 1
  )
  SELECT count(*) INTO v_tel FROM d_tel;

  WITH d_aud AS (
    DELETE FROM workspace_audit_logs
    WHERE ctid IN (
      SELECT ctid FROM workspace_audit_logs WHERE created_at < cutoff LIMIT 2000
    )
    RETURNING 1
  )
  SELECT count(*) INTO v_aud FROM d_aud;

  WITH d_gw AS (
    DELETE FROM ai_gateway_requests
    WHERE ctid IN (
      SELECT ctid FROM ai_gateway_requests WHERE created_at < cutoff LIMIT 2000
    )
    RETURNING 1
  )
  SELECT count(*) INTO v_gw FROM d_gw;

  DELETE FROM hopper_revoked_tokens
  WHERE ctid IN (
    SELECT ctid FROM hopper_revoked_tokens WHERE expires_at < NOW() LIMIT 2000
  );

  RETURN QUERY SELECT v_tel, v_aud, v_gw;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ==============================================================================
-- PostgREST & runtime role isolation (consistent with migration 0016 & 0017)
-- ==============================================================================
DO $$
DECLARE
  target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE hopper_revoked_tokens FROM %I', target_role);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    EXECUTE 'DROP POLICY IF EXISTS hopper_revoked_tokens_runtime ON hopper_revoked_tokens';
    EXECUTE 'CREATE POLICY hopper_revoked_tokens_runtime ON hopper_revoked_tokens FOR ALL TO hopper_app USING (true) WITH CHECK (true)';
  END IF;
END $$;
