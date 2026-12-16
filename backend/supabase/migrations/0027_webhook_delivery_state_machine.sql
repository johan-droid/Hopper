-- 0027_webhook_delivery_state_machine.sql
-- Hopper webhook deliveries now carry an explicit state machine with
-- processing leases instead of a single insert-once claim row.
--
-- States:
--   received         -> persisted, not yet claimed
--   processing       -> a handler owns a lease (lease_token + lease_expires_at)
--   completed        -> handled; replays are duplicate_ignored
--   retryable_failed -> handler failed transiently (429/503/500); a replay with
--                       the same delivery_id is accepted again
--   dead_lettered    -> attempt budget spent; replays are rejected
--
-- Why: previously the delivery id was claimed before any work and the claim
-- survived a failed request (rate limit, enqueue failure, handler crash). The
-- GitHub retry carried the same delivery id and was swallowed as a duplicate,
-- permanently losing the CI event. A processing lease also lets a crashed
-- consumer's delivery be taken over after the lease expires.
--
-- Forward-only and idempotent: existing rows default to `received` (attempts 0)
-- so a redelivery of a pre-migration claim is processed once more; job enqueue
-- is idempotent per GitHub job identity, so this cannot duplicate work.

ALTER TABLE hopper_webhook_deliveries
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'received',
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lease_token TEXT,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE hopper_webhook_deliveries
  DROP CONSTRAINT IF EXISTS hopper_webhook_deliveries_state_check;

ALTER TABLE hopper_webhook_deliveries
  ADD CONSTRAINT hopper_webhook_deliveries_state_check
  CHECK (state IN ('received', 'processing', 'completed', 'retryable_failed', 'dead_lettered'));

CREATE INDEX IF NOT EXISTS idx_hopper_webhook_deliveries_state
  ON hopper_webhook_deliveries (state, lease_expires_at);

-- Atomically claim a delivery for processing.
-- Returns the new lease token and attempt count when accepted; otherwise the
-- current state and why it was rejected (in_flight, completed, dead_lettered).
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
  -- Claim an existing row that is retryable or whose processing lease expired.
  UPDATE hopper_webhook_deliveries
     SET state = 'processing',
         attempts = attempts + 1,
         lease_token = p_lease_token,
         lease_expires_at = NOW() + make_interval(secs => v_lease_seconds),
         last_error = NULL,
         updated_at = NOW()
   WHERE delivery_id = p_delivery_id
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
    -- Narrow race (row deleted by pruning between the two statements).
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

-- Release a processing lease after a failure.
-- p_consume_attempt = FALSE refunds the attempt so backpressure (rate limit)
-- never consumes the event's retry budget. Exhausting the budget dead-letters.
CREATE OR REPLACE FUNCTION hopper_fail_webhook_delivery(
  p_delivery_id    TEXT,
  p_lease_token    TEXT,
  p_error          TEXT,
  p_max_attempts   INTEGER DEFAULT 5,
  p_consume_attempt BOOLEAN DEFAULT TRUE
)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_state TEXT;
BEGIN
  UPDATE hopper_webhook_deliveries
     SET attempts = GREATEST(attempts - CASE WHEN p_consume_attempt THEN 0 ELSE 1 END, 0),
         state = CASE
           WHEN GREATEST(attempts - CASE WHEN p_consume_attempt THEN 0 ELSE 1 END, 0)
                >= GREATEST(1, COALESCE(p_max_attempts, 5))
             THEN 'dead_lettered'
           ELSE 'retryable_failed'
         END,
         last_error = LEFT(COALESCE(p_error, 'unknown error'), 1000),
         lease_token = NULL,
         lease_expires_at = NULL,
         updated_at = NOW()
   WHERE delivery_id = p_delivery_id
     AND lease_token = p_lease_token
     AND state = 'processing'
  RETURNING state INTO v_state;

  RETURN COALESCE(v_state, 'lease_lost');
END;
$$;

-- Mark a delivery completed for the current lease owner.
CREATE OR REPLACE FUNCTION hopper_complete_webhook_delivery(
  p_delivery_id TEXT,
  p_lease_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
  affected INTEGER;
BEGIN
  UPDATE hopper_webhook_deliveries
     SET state = 'completed',
         lease_token = NULL,
         lease_expires_at = NULL,
         last_error = NULL,
         updated_at = NOW()
   WHERE delivery_id = p_delivery_id
     AND lease_token = p_lease_token
     AND state = 'processing';

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected > 0;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
    GRANT EXECUTE ON FUNCTION hopper_begin_webhook_delivery(TEXT, TEXT, TEXT, INTEGER, INTEGER) TO hopper_app;
    GRANT EXECUTE ON FUNCTION hopper_fail_webhook_delivery(TEXT, TEXT, TEXT, INTEGER, BOOLEAN) TO hopper_app;
    GRANT EXECUTE ON FUNCTION hopper_complete_webhook_delivery(TEXT, TEXT) TO hopper_app;
  END IF;
END
$$;
