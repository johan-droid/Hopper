-- 0025_sync_credential_lifecycle.sql
-- Hardens workspace_sync_states for durable retryable vs terminal credential
-- lifecycles, concurrent sync request fencing, and explicit revocation.

ALTER TABLE workspace_sync_states
  ADD COLUMN IF NOT EXISTS active_sync_request_id TEXT,
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retryable BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

ALTER TABLE workspace_sync_states
  DROP CONSTRAINT IF EXISTS workspace_sync_states_status_check;

ALTER TABLE workspace_sync_states
  ADD CONSTRAINT workspace_sync_states_status_check
  CHECK (status IN ('idle', 'queued', 'syncing', 'completed', 'failed', 'reauth_required'));
