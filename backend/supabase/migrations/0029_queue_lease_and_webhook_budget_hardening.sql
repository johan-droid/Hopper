-- 0029_queue_lease_and_webhook_budget_hardening.sql
-- Wave 2 durable-queue hardening:
--   1. hopper_reap_expired_job_locks now writes exhausted jobs to the
--      dead-letter ledger instead of only flipping status to 'dead'.
--   2. hopper_begin_webhook_delivery no longer re-claims an expired lease or
--      retryable_failed row whose attempt budget is already spent; those rows
--      transition to 'dead_lettered' instead of retrying forever.
--
-- Forward-only and idempotent.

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

DROP FUNCTION IF EXISTS hopper_begin_webhook_delivery(TEXT, TEXT, TEXT, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION hopper_begin_webhook_delivery(
  p_delivery_id  TEXT,
  p_source       TEXT,
  p_lease_token  TEXT,
  p_lease_seconds INTEGER DEFAULT 60,
  p_max_attempts INTEGER DEFAULT 5
)
RETURNS TABLE (out_accepted BOOLEAN, out_state TEXT, out_lease_token TEXT, out_attempts INTEGER, out_reason TEXT)
LANGUAGE plpgsql
AS $$
DECLARE
  v_row hopper_webhook_deliveries%ROWTYPE;
  v_lease_seconds INTEGER := GREATEST(1, COALESCE(p_lease_seconds, 60));
  v_max_attempts  INTEGER := GREATEST(1, COALESCE(p_max_attempts, 5));
BEGIN
  -- Claim an existing row that is retryable or whose processing lease expired,
  -- but never beyond the attempt budget. Spent rows fall through to the
  -- dead-letter transition below.
  UPDATE hopper_webhook_deliveries
     SET state = 'processing',
         attempts = attempts + 1,
         lease_token = p_lease_token,
         lease_expires_at = NOW() + make_interval(secs => v_lease_seconds),
         last_error = NULL,
         updated_at = NOW()
   WHERE delivery_id = p_delivery_id
     AND attempts < v_max_attempts
     AND (
       state IN ('received', 'retryable_failed')
       OR (state = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at <= NOW())
     )
  RETURNING * INTO v_row;

  IF v_row.delivery_id IS NOT NULL THEN
    RETURN QUERY SELECT TRUE, 'processing'::TEXT, p_lease_token, v_row.attempts, 'claimed'::TEXT;
    RETURN;
  END IF;

  -- No claimable row: either this is the first delivery or a concurrent
  -- transaction already holds it. Try a fresh insert; conflict is benign.
  INSERT INTO hopper_webhook_deliveries (
    delivery_id, source, state, attempts, lease_token, lease_expires_at, updated_at
  )
  VALUES (
    p_delivery_id, COALESCE(p_source, 'github'), 'processing', 1, p_lease_token,
    NOW() + make_interval(secs => v_lease_seconds), NOW()
  )
  ON CONFLICT (delivery_id) DO NOTHING
  RETURNING * INTO v_row;

  IF v_row.delivery_id IS NOT NULL THEN
    RETURN QUERY SELECT TRUE, 'processing'::TEXT, p_lease_token, 1, 'claimed'::TEXT;
    RETURN;
  END IF;

  -- Another transaction owns or finished the row. Read the committed state.
  SELECT * INTO v_row FROM hopper_webhook_deliveries WHERE delivery_id = p_delivery_id;
  IF v_row.delivery_id IS NULL THEN
    RETURN QUERY SELECT FALSE, 'received'::TEXT, NULL::TEXT, 0, 'contended'::TEXT;
    RETURN;
  END IF;

  -- A crashed handler whose lease expired after its attempt budget was spent
  -- is dead-lettered rather than taken over forever.
  IF v_row.state = 'processing'
     AND (v_row.lease_expires_at IS NULL OR v_row.lease_expires_at <= NOW())
     AND v_row.attempts >= v_max_attempts THEN
    UPDATE hopper_webhook_deliveries
       SET state = 'dead_lettered',
           lease_token = NULL,
           lease_expires_at = NULL,
           last_error = COALESCE(last_error, 'processing lease expired at attempt budget'),
           updated_at = NOW()
     WHERE delivery_id = p_delivery_id;
    RETURN QUERY SELECT FALSE, 'dead_lettered'::TEXT, NULL::TEXT, v_row.attempts, 'dead_lettered'::TEXT;
    RETURN;
  END IF;

  IF v_row.state = 'retryable_failed' AND v_row.attempts >= v_max_attempts THEN
    UPDATE hopper_webhook_deliveries
       SET state = 'dead_lettered', updated_at = NOW()
     WHERE delivery_id = p_delivery_id;
    RETURN QUERY SELECT FALSE, 'dead_lettered'::TEXT, NULL::TEXT, v_row.attempts, 'dead_lettered'::TEXT;
    RETURN;
  END IF;

  IF v_row.state = 'processing' THEN
    RETURN QUERY SELECT FALSE, 'processing'::TEXT, NULL::TEXT, v_row.attempts, 'in_flight'::TEXT;
  ELSIF v_row.state = 'completed' THEN
    RETURN QUERY SELECT FALSE, 'completed'::TEXT, NULL::TEXT, v_row.attempts, 'completed'::TEXT;
  ELSIF v_row.state = 'dead_lettered' THEN
    RETURN QUERY SELECT FALSE, 'dead_lettered'::TEXT, NULL::TEXT, v_row.attempts, 'dead_lettered'::TEXT;
  END IF;

  RETURN QUERY SELECT FALSE, v_row.state, NULL::TEXT, v_row.attempts, 'rejected'::TEXT;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    GRANT EXECUTE ON FUNCTION hopper_reap_expired_job_locks(INTEGER) TO hopper_app;
    GRANT EXECUTE ON FUNCTION hopper_begin_webhook_delivery(TEXT, TEXT, TEXT, INTEGER, INTEGER) TO hopper_app;
  END IF;
END
$$;
