-- 0032_database_hardening_and_indexes.sql
-- Phase 03 Database Engineering & Migration Audit Remediations (BE-017, BE-018 partial, BE-021).
-- Forward-only and idempotent. Never modifies historical migrations 0001-0031.
--
-- Remediates:
--   1. BE-017 (High): Revoke default PUBLIC EXECUTE privilege from all Hopper custom
--      functions in `public` (and lock down default privileges for future functions).
--      Previously 0016/0017 revoked from anon/authenticated only, leaving PUBLIC:EXECUTE
--      intact — allowing `anon` to invoke SECURITY DEFINER functions such as
--      hopper_prune_operational_records(INT) and get_user_workspace_ids(UUID).
--      Migrations 0027/0029 also dropped & recreated hopper_begin_webhook_delivery
--      after 0016, resetting its ACL to PUBLIC.
--   2. BE-018 (partial, system telemetry tables only): Grant hopper_app runtime write
--      policies on the two non-tenant AI gateway telemetry/coordination tables
--      (ai_gateway_requests, ai_circuit_breakers) created in 0014 with SELECT-only RLS.
--      Tenant tables (workspaces, user_profiles, organizations, user_onboarding_states,
--      etc.) intentionally retain strict RLS and are NOT widened here.
--   3. BE-021 (Medium): Add missing indexes on hot FK/lookup columns (notably
--      workspace_members(user_id), workspaces(owner_id), and
--      failure_signatures(signature_hash)) and drop 2 exact/redundant duplicate indexes.

-- ==============================================================================
-- 1. BE-017: Revoke PUBLIC / anon / authenticated EXECUTE on Hopper functions
--    and restore least-privilege EXECUTE only for hopper_app.
--    Note: hopper_set_runtime_role_password(text) stays owner-only per 0022.
-- ==============================================================================
DO $$
DECLARE
  fn_rec RECORD;
  target_role TEXT;
BEGIN
  FOR fn_rec IN
    SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (
        p.proname LIKE 'hopper_%'
        OR p.proname LIKE 'get_user_%'
        OR p.proname LIKE 'is_workspace_%'
        OR p.proname LIKE 'inherit_%'
        OR p.proname LIKE 'trg_%'
      )
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC',
      fn_rec.proname,
      fn_rec.args
    );

    FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
        EXECUTE format(
          'REVOKE ALL ON FUNCTION public.%I(%s) FROM %I',
          fn_rec.proname,
          fn_rec.args,
          target_role
        );
      END IF;
    END LOOP;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app')
       AND fn_rec.proname <> 'hopper_set_runtime_role_password' THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.%I(%s) TO hopper_app',
        fn_rec.proname,
        fn_rec.args
      );
    END IF;
  END LOOP;

  -- Lock down future functions created by the migration role.
  EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC';
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM %I',
        target_role
      );
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 2. BE-018 (System tables only): Allow hopper_app to write AI gateway telemetry
--    and circuit-breaker state (0014 enabled RLS with SELECT-only policies).
-- ==============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    DROP POLICY IF EXISTS ai_gateway_requests_runtime ON ai_gateway_requests;
    CREATE POLICY ai_gateway_requests_runtime
      ON ai_gateway_requests
      FOR ALL
      TO hopper_app
      USING (true)
      WITH CHECK (true);

    DROP POLICY IF EXISTS ai_circuit_breakers_runtime ON ai_circuit_breakers;
    CREATE POLICY ai_circuit_breakers_runtime
      ON ai_circuit_breakers
      FOR ALL
      TO hopper_app
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- ==============================================================================
-- 3. BE-021: Add missing hot FK/lookup indexes & remove duplicate indexes
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id
  ON workspace_members(user_id);

CREATE INDEX IF NOT EXISTS idx_workspaces_owner_id
  ON workspaces(owner_id);

CREATE INDEX IF NOT EXISTS idx_failure_signatures_signature_hash
  ON failure_signatures(signature_hash);

CREATE INDEX IF NOT EXISTS idx_user_profiles_current_workspace_id
  ON user_profiles(current_workspace_id)
  WHERE current_workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_workspace_sync_states_user_profile_id
  ON workspace_sync_states(user_profile_id);

CREATE INDEX IF NOT EXISTS idx_feedback_submissions_workspace_id
  ON feedback_submissions(workspace_id)
  WHERE workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_onboarding_states_workspace_id
  ON user_onboarding_states(workspace_id)
  WHERE workspace_id IS NOT NULL;

-- Exact duplicate of UNIQUE(repo_id, signature_hash) backing index
DROP INDEX IF EXISTS idx_signatures_repo_hash;

-- Redundant with idx_hopper_job_dead_letters_created (created_at DESC)
DROP INDEX IF EXISTS idx_hopper_job_dead_letters_created_at;
