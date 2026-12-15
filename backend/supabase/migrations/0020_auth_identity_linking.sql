-- 0020_auth_identity_linking.sql
-- Safe multi-provider identity linking for Supabase Auth (GitHub OAuth + Email/Password).
-- Never merges accounts based solely on unverified emails. Forward-only & idempotent.

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS email TEXT;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS github_user_id BIGINT;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'github';

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_profiles_github_user_id
  ON user_profiles(github_user_id)
  WHERE github_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_email_lower
  ON user_profiles(LOWER(email))
  WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_auth_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_profile_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'email', 'supabase_github')),
  provider_user_id TEXT NOT NULL,
  email TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_auth_identities_profile
  ON user_auth_identities(user_profile_id);

ALTER TABLE user_auth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_auth_identities FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE user_auth_identities FROM %I', target_role);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    DROP POLICY IF EXISTS user_auth_identities_runtime ON user_auth_identities;
    CREATE POLICY user_auth_identities_runtime
      ON user_auth_identities FOR ALL TO hopper_app USING (true) WITH CHECK (true);
  END IF;
END $$;
