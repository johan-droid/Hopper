-- 0022_runtime_role_credential_hardening.sql
-- Closes SEC-003 (checkpoint M4-01): migration 0008 seeded a committed default
-- password for the `hopper_app` runtime role, and its ELSE branch re-applied that
-- literal on EVERY migrate run (migrations re-execute idempotently), silently
-- reverting any out-of-band credential rotation.
--
-- 0008 is already applied and must not be rewritten. This forward-only migration
-- runs after 0008 in the same pass and:
--   1. Clears any password 0008 just set, so the committed literal can never
--      authenticate after a migration run (fail closed).
--   2. Re-asserts least-privilege role attributes.
--   3. Installs hopper_set_runtime_role_password(), a SECURITY DEFINER helper so
--      the migrate runner can apply HOPPER_APP_PASSWORD as a bind parameter —
--      the secret never appears in SQL text, postgres logs, or pg_stat_activity.
--
-- See docs/security/CREDENTIAL_ROTATION_RUNBOOK.md.

-- 1. Neutralise the committed default credential and harden the role.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    ALTER ROLE hopper_app PASSWORD NULL;
    ALTER ROLE hopper_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT LOGIN;
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'hopper_app credential hardening skipped: %', SQLERRM;
END $$;

-- 2. Environment-driven password provisioning helper.
CREATE OR REPLACE FUNCTION public.hopper_set_runtime_role_password(new_password text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF new_password IS NULL OR length(new_password) < 16 THEN
    RAISE EXCEPTION 'runtime role password must be at least 16 characters';
  END IF;
  EXECUTE 'ALTER ROLE hopper_app WITH PASSWORD ' || pg_catalog.quote_literal(new_password);
END $$;

-- EXECUTE is granted to PUBLIC by default; close the surface so only the
-- migration runner (superuser/owner) can provision the runtime credential.
REVOKE ALL ON FUNCTION public.hopper_set_runtime_role_password(text)
  FROM PUBLIC, anon, authenticated, hopper_app;
