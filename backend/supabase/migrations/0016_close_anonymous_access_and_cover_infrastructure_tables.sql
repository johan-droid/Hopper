-- 0016_close_anonymous_access_and_cover_infrastructure_tables.sql
--
-- Audit findings this migration closes:
--
--   1. Six infrastructure tables had RLS disabled entirely:
--        hopper_job_queue, hopper_job_dead_letters, hopper_webhook_deliveries,
--        hopper_rate_limits, hopper_processed_events, hopper_diagnosis_locks
--      They hold raw job payloads (CI log snippets), webhook delivery ids and
--      tenant rate-limit keys.
--
--   2. Tenant policies use `auth.uid() IS NULL OR ...` as a service-context
--      escape. An anonymous PostgREST request also has a NULL uid, so the
--      clause matches it instead of only matching the backend.
--
--   3. Supabase grants `anon` / `authenticated` access to tables created in
--      `public` by default, so a table-level revoke is required in addition to
--      RLS.
--
-- The Express API is the only data path in this product; the frontend uses
-- Supabase solely for auth (session, sign-out). Therefore direct PostgREST
-- table access is revoked for `anon` and `authenticated`. RLS stays enabled as
-- defence in depth, and the dedicated runtime role keeps the access it needs.
--
-- This migration is forward-only and idempotent.

-- ==============================================================================
-- 1. Revoke PostgREST table access from anonymous and end-user roles
-- ==============================================================================
DO $$
DECLARE
  target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', target_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', target_role);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', target_role);
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I',
        target_role
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',
        target_role
      );
      RAISE NOTICE '0016: revoked public-schema access from %', target_role;
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 2. Enable RLS on infrastructure tables (defence in depth)
-- ==============================================================================
ALTER TABLE hopper_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_job_dead_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_processed_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_diagnosis_locks ENABLE ROW LEVEL SECURITY;

-- ==============================================================================
-- 3. Runtime-role policies for those tables
--    Scoped TO hopper_app so restoring a grant to another role still yields
--    "no policy applies". service_role and the table owner bypass RLS.
-- ==============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    EXECUTE 'DROP POLICY IF EXISTS hopper_job_queue_runtime ON hopper_job_queue';
    EXECUTE 'CREATE POLICY hopper_job_queue_runtime ON hopper_job_queue FOR ALL TO hopper_app USING (true) WITH CHECK (true)';

    EXECUTE 'DROP POLICY IF EXISTS hopper_job_dead_letters_runtime ON hopper_job_dead_letters';
    EXECUTE 'CREATE POLICY hopper_job_dead_letters_runtime ON hopper_job_dead_letters FOR ALL TO hopper_app USING (true) WITH CHECK (true)';

    EXECUTE 'DROP POLICY IF EXISTS hopper_webhook_deliveries_runtime ON hopper_webhook_deliveries';
    EXECUTE 'CREATE POLICY hopper_webhook_deliveries_runtime ON hopper_webhook_deliveries FOR ALL TO hopper_app USING (true) WITH CHECK (true)';

    EXECUTE 'DROP POLICY IF EXISTS hopper_rate_limits_runtime ON hopper_rate_limits';
    EXECUTE 'CREATE POLICY hopper_rate_limits_runtime ON hopper_rate_limits FOR ALL TO hopper_app USING (true) WITH CHECK (true)';

    EXECUTE 'DROP POLICY IF EXISTS hopper_processed_events_runtime ON hopper_processed_events';
    EXECUTE 'CREATE POLICY hopper_processed_events_runtime ON hopper_processed_events FOR ALL TO hopper_app USING (true) WITH CHECK (true)';

    EXECUTE 'DROP POLICY IF EXISTS hopper_diagnosis_locks_runtime ON hopper_diagnosis_locks';
    EXECUTE 'CREATE POLICY hopper_diagnosis_locks_runtime ON hopper_diagnosis_locks FOR ALL TO hopper_app USING (true) WITH CHECK (true)';
  ELSE
    RAISE NOTICE '0016: hopper_app role absent; infrastructure policies skipped';
  END IF;
END $$;
