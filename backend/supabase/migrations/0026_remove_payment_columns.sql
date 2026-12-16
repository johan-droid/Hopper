-- 0026_remove_payment_columns.sql
-- Hopper is free for all users: the billing and payment system has been
-- removed from the product. This migration drops the payment-only identifier
-- columns on `organizations`.
--
-- Both columns were written exclusively by the removed Stripe checkout session
-- and Stripe webhook handlers, and no remaining code path reads them. They are
-- nullable with no foreign keys, no triggers and no dependent views, so the
-- drop is safe and carries no data-integrity risk.
--
-- Forward-only and idempotent: `DROP COLUMN IF EXISTS` is safe to re-run, and
-- this file is never edited once applied.
--
-- Intentionally NOT dropped here: `plan`, `monthly_run_limit`,
-- `runs_used_this_period` and `billing_period_reset_at`. These are inert
-- configuration/history rather than payment objects — `plan` still selects the
-- AI budget defaults seeded by 0012 — and nothing gates access on them any
-- more. Dropping them would break budget configuration for no product benefit.

ALTER TABLE organizations DROP COLUMN IF EXISTS stripe_customer_id;
ALTER TABLE organizations DROP COLUMN IF EXISTS stripe_subscription_id;
