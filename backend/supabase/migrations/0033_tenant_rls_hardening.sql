-- 0033_tenant_rls_hardening.sql
-- Phase 05 Multi-Tenant Security & Authorization Audit Remediations (BE-023).
-- Forward-only and idempotent. Never modifies historical migrations 0001-0032.
-- Never weakens RLS; strictly tightens tenant-isolation boundaries.
--
-- Remediates:
--   1. BE-023 (High): `repositories_insert_policy` and `repositories_update_policy`
--      allowed `workspace_id IS NULL`, enabling an authenticated tenant (via hopper_app
--      with request.jwt.claim.sub set) to INSERT an orphan repository under ANOTHER
--      tenant's `org_id` with `workspace_id = NULL` because `inherit_repository_workspace_id`
--      cannot read the foreign organization under RLS.
--      Now `workspace_id IS NULL` is permitted ONLY when the caller is a member/admin
--      of the parent organization's workspace.
--   2. BE-023 (defense-in-depth): Protect `user_profiles.{role,is_feedback_admin,
--      is_security_reviewer}` from self-modification whenever an authenticated tenant
--      claim (`request.jwt.claim.sub`) is active.

-- ==============================================================================
-- 1. Tighten repositories INSERT / UPDATE RLS policies (no NULL workspace bypass)
-- ==============================================================================
DROP POLICY IF EXISTS repositories_insert_policy ON repositories;
CREATE POLICY repositories_insert_policy ON repositories
  FOR INSERT
  WITH CHECK (
    (
      workspace_id IS NOT NULL
      AND workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
    )
    OR (
      workspace_id IS NULL
      AND EXISTS (
        SELECT 1 FROM organizations o
        WHERE o.id = repositories.org_id
          AND o.workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
      )
    )
  );

DROP POLICY IF EXISTS repositories_update_policy ON repositories;
CREATE POLICY repositories_update_policy ON repositories
  FOR UPDATE
  USING (
    (
      workspace_id IS NOT NULL
      AND public.is_workspace_admin_or_owner(workspace_id, auth.uid())
    )
    OR (
      workspace_id IS NULL
      AND EXISTS (
        SELECT 1 FROM organizations o
        WHERE o.id = repositories.org_id
          AND public.is_workspace_admin_or_owner(o.workspace_id, auth.uid())
      )
    )
  )
  WITH CHECK (
    (
      workspace_id IS NOT NULL
      AND public.is_workspace_admin_or_owner(workspace_id, auth.uid())
    )
    OR (
      workspace_id IS NULL
      AND EXISTS (
        SELECT 1 FROM organizations o
        WHERE o.id = repositories.org_id
          AND public.is_workspace_admin_or_owner(o.workspace_id, auth.uid())
      )
    )
  );

-- ==============================================================================
-- 2. Block self-escalation of user_profiles privilege columns under tenant RLS
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.trg_protect_user_profile_privileges()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NULLIF(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_feedback_admin IS DISTINCT FROM OLD.is_feedback_admin
       OR NEW.is_security_reviewer IS DISTINCT FROM OLD.is_security_reviewer THEN
      RAISE EXCEPTION 'Cannot modify protected user profile privilege columns under tenant session'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_profile_privileges ON user_profiles;
CREATE TRIGGER trg_protect_user_profile_privileges
  BEFORE UPDATE ON user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_user_profile_privileges();

-- Preserve BE-017: no PUBLIC/anon/authenticated EXECUTE on custom trigger functions
REVOKE ALL ON FUNCTION public.trg_protect_user_profile_privileges() FROM PUBLIC;
DO $$
DECLARE
  target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.trg_protect_user_profile_privileges() FROM %I', target_role);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    GRANT EXECUTE ON FUNCTION public.trg_protect_user_profile_privileges() TO hopper_app;
  END IF;
END $$;
