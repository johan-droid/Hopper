-- 0034_queue_processed_events_lease_and_recovery.sql
-- Phase 08 durable queue hardening (BE-039):
--   1. Distinguish in-flight vs. completed rows in hopper_processed_events with
--      a lease_expires_at timestamp so a SIGKILLed worker cannot permanently
--      poison an idempotency key and silently drop the retried job.
--   2. hopper_complete_processed_event() transitions an event to 'completed'.
--   3. hopper_reap_expired_job_locks() deletes uncompleted 'in_flight' claims
--      for reaped jobs while preserving 'completed' claims (and retains 0029's
--      atomic dead-letter insert).
--   4. Preserves BE-017 privilege hygiene (no PUBLIC/anon/authenticated EXECUTE).
--
-- Forward-only and idempotent.

ALTER TABLE hopper_processed_events
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('in_flight', 'completed'));

ALTER TABLE hopper_processed_events
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_hopper_processed_events_in_flight
  ON hopper_processed_events (lease_expires_at)
  WHERE status = 'in_flight';

CREATE OR REPLACE FUNCTION hopper_claim_processed_event(p_event_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
  claimed BOOLEAN := FALSE;
BEGIN
  INSERT INTO hopper_processed_events (event_key, status, processed_at, lease_expires_at)
  VALUES (p_event_key, 'in_flight', NOW(), NOW() + INTERVAL '10 minutes')
  ON CONFLICT (event_key) DO UPDATE
    SET processed_at = NOW(),
        lease_expires_at = NOW() + INTERVAL '10 minutes'
    WHERE hopper_processed_events.status = 'in_flight'
      AND hopper_processed_events.lease_expires_at IS NOT NULL
      AND hopper_processed_events.lease_expires_at <= NOW()
  RETURNING TRUE INTO claimed;

  RETURN COALESCE(claimed, FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION hopper_complete_processed_event(p_event_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
  updated_rows INTEGER;
BEGIN
  INSERT INTO hopper_processed_events (event_key, status, processed_at, lease_expires_at)
  VALUES (p_event_key, 'completed', NOW(), NULL)
  ON CONFLICT (event_key) DO UPDATE
    SET status = 'completed',
        processed_at = NOW(),
        lease_expires_at = NULL;

  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  RETURN updated_rows > 0;
END;
$$;

CREATE OR REPLACE FUNCTION hopper_reap_expired_job_locks(p_limit INTEGER DEFAULT 100)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  reaped INTEGER;
BEGIN
  WITH expired AS (
    SELECT id FROM hopper_job_queue
    WHERE status = 'processing'
      AND lock_expires_at IS NOT NULL
      AND lock_expires_at < NOW()
    ORDER BY lock_expires_at ASC
    LIMIT GREATEST(1, LEAST(p_limit, 500))
    FOR UPDATE SKIP LOCKED
  ),
  updated AS (
    UPDATE hopper_job_queue j
    SET status          = CASE WHEN j.attempts >= j.max_attempts THEN 'dead' ELSE 'failed' END,
        locked_at       = NULL,
        locked_by       = NULL,
        lock_expires_at = NULL,
        last_error      = COALESCE(j.last_error, 'lock expired: consumer did not complete the job'),
        available_at    = NOW(),
        updated_at      = NOW()
    FROM expired e
    WHERE j.id = e.id
    RETURNING j.id, j.queue_name, j.job_type, j.idempotency_key, j.payload,
              j.org_login, j.repo_full_name, j.attempts, j.max_attempts,
              j.last_error, j.status
  ),
  released_claims AS (
    DELETE FROM hopper_processed_events p
    USING updated u
    WHERE p.event_key = u.idempotency_key
      AND p.status = 'in_flight'
    RETURNING 1
  ),
  dead_letters AS (
    INSERT INTO hopper_job_dead_letters
      (job_id, queue_name, job_type, idempotency_key, payload,
       org_login, repo_full_name, attempts, last_error)
    SELECT id, queue_name, job_type, idempotency_key, payload,
           org_login, repo_full_name, attempts, last_error
    FROM updated
    WHERE status = 'dead'
    RETURNING 1
  )
  SELECT COUNT(*) INTO reaped FROM updated;

  RETURN COALESCE(reaped, 0);
END;
$$;

-- Preserve BE-017: lock down EXECUTE on all replaced/created functions.
DO $$
BEGIN
  REVOKE ALL ON FUNCTION hopper_claim_processed_event(TEXT) FROM PUBLIC;
  REVOKE ALL ON FUNCTION hopper_complete_processed_event(TEXT) FROM PUBLIC;
  REVOKE ALL ON FUNCTION hopper_reap_expired_job_locks(INTEGER) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION hopper_claim_processed_event(TEXT) FROM anon;
    REVOKE ALL ON FUNCTION hopper_complete_processed_event(TEXT) FROM anon;
    REVOKE ALL ON FUNCTION hopper_reap_expired_job_locks(INTEGER) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION hopper_claim_processed_event(TEXT) FROM authenticated;
    REVOKE ALL ON FUNCTION hopper_complete_processed_event(TEXT) FROM authenticated;
    REVOKE ALL ON FUNCTION hopper_reap_expired_job_locks(INTEGER) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    GRANT EXECUTE ON FUNCTION hopper_claim_processed_event(TEXT) TO hopper_app;
    GRANT EXECUTE ON FUNCTION hopper_complete_processed_event(TEXT) TO hopper_app;
    GRANT EXECUTE ON FUNCTION hopper_reap_expired_job_locks(INTEGER) TO hopper_app;
  END IF;
END
$$;
