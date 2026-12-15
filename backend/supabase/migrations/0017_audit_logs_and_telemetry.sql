-- 0017_audit_logs_and_telemetry.sql
-- Operational Audit Logs & Scrubbed System Telemetry Tables + Retention Pruning.
-- Forward-only, idempotent migration. Strictly follows 0016 RLS and role isolation rules.

-- ==============================================================================
-- 1. Workspace Audit Logs (security-sensitive actions per tenant workspace)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS workspace_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_audit_ws_created
  ON workspace_audit_logs(workspace_id, created_at DESC)
  WHERE workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_workspace_audit_action_created
  ON workspace_audit_logs(action, created_at DESC);

ALTER TABLE workspace_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_audit_logs_select_policy ON workspace_audit_logs;
CREATE POLICY workspace_audit_logs_select_policy ON workspace_audit_logs
  FOR SELECT
  USING (
    workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
  );

-- ==============================================================================
-- 2. System Telemetry Events (scrubbed operational, product, and integration metrics)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS system_telemetry_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
  event_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('api', 'product', 'integration', 'ai', 'job', 'security')),
  status TEXT NOT NULL DEFAULT 'ok',
  duration_ms INT,
  request_id TEXT,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sys_telemetry_ws_created
  ON system_telemetry_events(workspace_id, created_at DESC)
  WHERE workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sys_telemetry_category_created
  ON system_telemetry_events(category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sys_telemetry_created
  ON system_telemetry_events(created_at DESC);

ALTER TABLE system_telemetry_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_telemetry_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS system_telemetry_events_select_policy ON system_telemetry_events;
CREATE POLICY system_telemetry_events_select_policy ON system_telemetry_events
  FOR SELECT
  USING (
    workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
  );

-- ==============================================================================
-- 3. Bounded Retention Pruning Helper (used by scheduled cron drain)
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

  RETURN QUERY SELECT v_tel, v_aud, v_gw;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ==============================================================================
-- 4. PostgREST & Runtime Role Hardening (consistent with migration 0016)
-- ==============================================================================
DO $$
DECLARE
  target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE workspace_audit_logs FROM %I', target_role);
      EXECUTE format('REVOKE ALL ON TABLE system_telemetry_events FROM %I', target_role);
      EXECUTE format('REVOKE ALL ON FUNCTION public.hopper_prune_operational_records(INT) FROM %I', target_role);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    EXECUTE 'DROP POLICY IF EXISTS workspace_audit_logs_runtime ON workspace_audit_logs';
    EXECUTE 'CREATE POLICY workspace_audit_logs_runtime ON workspace_audit_logs FOR ALL TO hopper_app USING (true) WITH CHECK (true)';

    EXECUTE 'DROP POLICY IF EXISTS system_telemetry_events_runtime ON system_telemetry_events';
    EXECUTE 'CREATE POLICY system_telemetry_events_runtime ON system_telemetry_events FOR ALL TO hopper_app USING (true) WITH CHECK (true)';
  END IF;
END $$;
