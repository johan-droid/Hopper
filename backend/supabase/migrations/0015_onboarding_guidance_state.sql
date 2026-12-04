-- 0015_onboarding_guidance_state.sql
-- Adaptive Onboarding Guidance State, Suppression & Expiry Persistence

CREATE TABLE IF NOT EXISTS user_onboarding_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_profile_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
  guidance_id TEXT NOT NULL,
  guidance_version INT NOT NULL DEFAULT 1,
  lifecycle_status TEXT NOT NULL CHECK (
    lifecycle_status IN (
      'not_seen',
      'shown',
      'dismissed',
      'skipped',
      'completed',
      'expired',
      'superseded'
    )
  ),
  first_shown_at TIMESTAMPTZ,
  last_shown_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  dismissed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Separate partial unique indexes so NULL workspace_id (user-global guidance) is uniquely constrained
CREATE UNIQUE INDEX IF NOT EXISTS uq_onboarding_user_global
  ON user_onboarding_states (user_profile_id, guidance_id)
  WHERE workspace_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_onboarding_user_workspace
  ON user_onboarding_states (user_profile_id, workspace_id, guidance_id)
  WHERE workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_onboarding_profile_workspace
  ON user_onboarding_states (user_profile_id, workspace_id, updated_at DESC);

CREATE OR REPLACE FUNCTION public.get_user_profile_id(p_auth_uid UUID)
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
STABLE
AS $$
  SELECT id FROM user_profiles WHERE user_id = p_auth_uid LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_user_profile_id(UUID) TO PUBLIC;

ALTER TABLE user_onboarding_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_onboarding_states FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS onboarding_select_policy ON user_onboarding_states;
CREATE POLICY onboarding_select_policy ON user_onboarding_states
  FOR SELECT
  USING (
    user_profile_id = public.get_user_profile_id(auth.uid())
    AND (
      workspace_id IS NULL
      OR workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
      OR public.is_workspace_owner(workspace_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS onboarding_insert_policy ON user_onboarding_states;
CREATE POLICY onboarding_insert_policy ON user_onboarding_states
  FOR INSERT
  WITH CHECK (
    user_profile_id = public.get_user_profile_id(auth.uid())
    AND (
      workspace_id IS NULL
      OR workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
      OR public.is_workspace_owner(workspace_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS onboarding_update_policy ON user_onboarding_states;
CREATE POLICY onboarding_update_policy ON user_onboarding_states
  FOR UPDATE
  USING (
    user_profile_id = public.get_user_profile_id(auth.uid())
    AND (
      workspace_id IS NULL
      OR workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
      OR public.is_workspace_owner(workspace_id, auth.uid())
    )
  )
  WITH CHECK (
    user_profile_id = public.get_user_profile_id(auth.uid())
    AND (
      workspace_id IS NULL
      OR workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
      OR public.is_workspace_owner(workspace_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS onboarding_delete_policy ON user_onboarding_states;
CREATE POLICY onboarding_delete_policy ON user_onboarding_states
  FOR DELETE
  USING (
    user_profile_id = public.get_user_profile_id(auth.uid())
    AND (
      workspace_id IS NULL
      OR workspace_id IN (SELECT public.get_user_workspace_ids(auth.uid()))
      OR public.is_workspace_owner(workspace_id, auth.uid())
    )
  );

DO $$
BEGIN
  GRANT SELECT, INSERT, UPDATE, DELETE ON user_onboarding_states TO hopper_app;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
