-- 0021_extended_operational_retention.sql
-- Extends bounded retention cleanup to GitHub integration audit events,
-- stale API rate-limit rows, and reaped dead-letter records. Forward-only and
-- idempotent; preserves existing 0016/0018 role isolation and RLS.

CREATE INDEX IF NOT EXISTS idx_github_integration_audit_created_at
  ON github_integration_audit_events(created_at);

CREATE INDEX IF NOT EXISTS idx_hopper_job_dead_letters_created_at
  ON hopper_job_dead_letters(created_at);

CREATE INDEX IF NOT EXISTS idx_github_api_rate_limits_last_request
  ON github_api_rate_limits(last_request_at);

CREATE OR REPLACE FUNCTION public.hopper_prune_extended_records(retention_days INT DEFAULT 90)
RETURNS TABLE(
  deleted_github_audit BIGINT,
  deleted_dead_letters BIGINT,
  deleted_rate_limits BIGINT
) AS $$
DECLARE
  cutoff TIMESTAMPTZ := NOW() - make_interval(days => GREATEST(1, retention_days));
  v_gh BIGINT := 0;
  v_dl BIGINT := 0;
  v_rl BIGINT := 0;
BEGIN
  WITH d_gh AS (
    DELETE FROM github_integration_audit_events
    WHERE ctid IN (
      SELECT ctid FROM github_integration_audit_events WHERE created_at < cutoff LIMIT 2000
    )
    RETURNING 1
  )
  SELECT count(*) INTO v_gh FROM d_gh;

  WITH d_dl AS (
    DELETE FROM hopper_job_dead_letters
    WHERE ctid IN (
      SELECT ctid FROM hopper_job_dead_letters WHERE created_at < cutoff LIMIT 2000
    )
    RETURNING 1
  )
  SELECT count(*) INTO v_dl FROM d_dl;

  WITH d_rl AS (
    DELETE FROM github_api_rate_limits
    WHERE ctid IN (
      SELECT ctid FROM github_api_rate_limits
      WHERE COALESCE(last_request_at, reset_at) < cutoff
      LIMIT 2000
    )
    RETURNING 1
  )
  SELECT count(*) INTO v_rl FROM d_rl;

  RETURN QUERY SELECT v_gh, v_dl, v_rl;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.hopper_prune_extended_records(INT) FROM PUBLIC;

DO $$
DECLARE
  target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.hopper_prune_extended_records(INT) FROM %I', target_role);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.hopper_prune_extended_records(INT) TO hopper_app';
  END IF;
END $$;
