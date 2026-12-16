-- 0028_drop_commercial_quota_columns.sql
-- Hopper is free for all users: drop unused commercial quota and billing
-- period columns from organizations. The `plan` column (DEFAULT 'free') is
-- retained as an inert column to avoid altering the legacy plan_tier enum.

ALTER TABLE organizations DROP COLUMN IF EXISTS monthly_run_limit;
ALTER TABLE organizations DROP COLUMN IF EXISTS runs_used_this_period;
ALTER TABLE organizations DROP COLUMN IF EXISTS billing_period_reset_at;
