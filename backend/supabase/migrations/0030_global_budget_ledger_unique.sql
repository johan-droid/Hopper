-- 0030_global_budget_ledger_unique.sql
-- Wave 4 carryover: prevent concurrent first-insert races from creating duplicate
-- active monthly budget ledger rows for the global ledger (organization_id NULL)
-- or for an organization. The controller inserts with ON CONFLICT DO NOTHING and
-- then re-selects the existing row FOR UPDATE.

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_budget_ledgers_global_active_period
  ON ai_budget_ledgers (period_start)
  WHERE organization_id IS NULL AND is_active = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_budget_ledgers_org_active_period
  ON ai_budget_ledgers (organization_id, period_start)
  WHERE organization_id IS NOT NULL AND is_active = TRUE;
