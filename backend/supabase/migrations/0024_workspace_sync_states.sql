-- 0024_workspace_sync_states.sql
-- Durable synchronization state and encrypted one-time token handoff for
-- asynchronous GitHub repository imports triggered after OAuth login.

CREATE TABLE IF NOT EXISTS workspace_sync_states (
  workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  user_profile_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'queued', 'syncing', 'completed', 'failed')),
  encrypted_github_token TEXT,
  organizations_synced INTEGER NOT NULL DEFAULT 0,
  repositories_synced INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_sync_states_status
  ON workspace_sync_states (status, updated_at DESC);

ALTER TABLE workspace_sync_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_sync_states FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_sync_states_tenant_isolation ON workspace_sync_states;
CREATE POLICY workspace_sync_states_tenant_isolation
  ON workspace_sync_states
  FOR ALL
  USING (
    workspace_id IN (SELECT get_user_workspace_ids(auth.uid()))
  )
  WITH CHECK (
    workspace_id IN (SELECT get_user_workspace_ids(auth.uid()))
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_sync_states TO hopper_app;
    DROP POLICY IF EXISTS workspace_sync_states_runtime_role ON workspace_sync_states;
    CREATE POLICY workspace_sync_states_runtime_role
      ON workspace_sync_states
      FOR ALL
      TO hopper_app
      USING (true)
      WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON workspace_sync_states FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON workspace_sync_states FROM authenticated;
  END IF;
END $$;
