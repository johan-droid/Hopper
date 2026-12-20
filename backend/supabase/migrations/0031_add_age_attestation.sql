-- 0031_add_age_attestation.sql
-- Records when a user attested they meet the minimum age requirement (13+)
-- for COPPA compliance. Nullable so existing and direct-OAuth profiles are
-- never falsely marked as attested until confirmed.

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS age_attested_at TIMESTAMPTZ NULL;

COMMENT ON COLUMN public.user_profiles.age_attested_at IS
  'Timestamp when the user confirmed they are at least 13 years old.';
