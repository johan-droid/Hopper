import { describe, it, expect } from 'vitest';
import { runMigrations } from '../src/db/migrator.js';
import { DatabaseExecutor, QueryResultLike } from '../src/db/client.js';

describe('Database Migrations', () => {
  it('applies every SQL migration in order, including the HNSW index', async () => {
    const executed: string[] = [];
    const executor: DatabaseExecutor = {
      query: async <T = any>(sql: string): Promise<QueryResultLike<T>> => {
        executed.push(sql);
        return { rows: [] as T[], rowCount: 0 };
      },
    };

    const result = await runMigrations(executor, process.cwd());

    expect(result.applied).toBe(true);
    // Advisory lock, per-migration BEGIN/COMMIT (except CONCURRENTLY), runtime-role probe + unlock.
    expect(executed[0]).toBe('SELECT pg_advisory_lock(hashtext($1))');
    expect(executed[executed.length - 1]).toBe('SELECT pg_advisory_unlock(hashtext($1))');
    expect(executed.filter((sql) => sql === 'BEGIN').length).toBe(33);
    expect(executed.filter((sql) => sql === 'COMMIT').length).toBe(33);

    const findMigration = (marker: string) => executed.find((sql) => sql.includes(marker)) || '';
    expect(findMigration('hopper_job_queue')).toContain('hopper_claim_jobs');
    expect(findMigration('0011_denormalize_workspace_id_and_leaf_rls.sql')).toContain('idx_failure_signatures_workspace_id');
    expect(findMigration('0012_organization_ai_budget_ledgers.sql')).toContain('organization_ai_budget_settings');
    expect(findMigration('0013_github_integration_and_rate_limiting.sql')).toContain('github_api_rate_limits');
    expect(findMigration('0013_github_integration_and_rate_limiting.sql')).toContain('github_integration_audit_events');
    expect(findMigration('0013_github_integration_and_rate_limiting.sql')).toContain('github_publication_attempts');
    expect(findMigration('0014_ai_gateway_and_circuit_breakers.sql')).toContain('ai_gateway_requests');
    expect(findMigration('0014_ai_gateway_and_circuit_breakers.sql')).toContain('ai_circuit_breakers');
    expect(findMigration('0015_onboarding_guidance_state.sql')).toContain('user_onboarding_states');
    expect(findMigration('0016_close_anonymous_access_and_cover_infrastructure_tables.sql')).toContain('hopper_job_queue ENABLE ROW LEVEL SECURITY');
    expect(findMigration('0016_close_anonymous_access_and_cover_infrastructure_tables.sql')).toContain('REVOKE ALL ON ALL TABLES IN SCHEMA public');
    expect(findMigration('0017_audit_logs_and_telemetry.sql')).toContain('workspace_audit_logs');
    expect(findMigration('0017_audit_logs_and_telemetry.sql')).toContain('system_telemetry_events');
    expect(findMigration('0017_audit_logs_and_telemetry.sql')).toContain('ENABLE ROW LEVEL SECURITY');
    expect(findMigration('hopper_revoked_tokens')).toContain('FORCE ROW LEVEL SECURITY');
    expect(findMigration('0019_feedback_and_security_disclosures.sql')).toContain('feedback_submissions');
    expect(findMigration('0019_feedback_and_security_disclosures.sql')).toContain('security_reports');
    expect(findMigration('0019_feedback_and_security_disclosures.sql')).toContain('hopper_notifications');
    expect(findMigration('0020_auth_identity_linking.sql')).toContain('user_auth_identities');
    expect(findMigration('0020_auth_identity_linking.sql')).toContain('email_verified');
    expect(findMigration('0021_extended_operational_retention.sql')).toContain('hopper_prune_extended_records');
    expect(findMigration('0021_extended_operational_retention.sql')).toContain('github_integration_audit_events');
    expect(findMigration('0021_extended_operational_retention.sql')).toContain('hopper_job_dead_letters');
    expect(findMigration('0022_runtime_role_credential_hardening.sql')).toContain('hopper_set_runtime_role_password');
    expect(findMigration('0022_runtime_role_credential_hardening.sql')).toContain('PASSWORD NULL');
    expect(findMigration('0023_operational_alert_state.sql')).toContain('hopper_alert_state');
    expect(findMigration("rolname = 'hopper_app'")) .toBeTruthy();
    expect(findMigration('0026_remove_payment_columns.sql')).toContain('DROP COLUMN IF EXISTS stripe_customer_id');
    expect(findMigration('0026_remove_payment_columns.sql')).toContain('DROP COLUMN IF EXISTS stripe_subscription_id');
    expect(findMigration('0027_webhook_delivery_state_machine.sql')).toContain('hopper_begin_webhook_delivery');
    expect(findMigration('0027_webhook_delivery_state_machine.sql')).toContain('hopper_fail_webhook_delivery');
    expect(findMigration('0027_webhook_delivery_state_machine.sql')).toContain('hopper_complete_webhook_delivery');
    expect(findMigration('0027_webhook_delivery_state_machine.sql')).toContain('dead_lettered');
    expect(findMigration('0028_drop_commercial_quota_columns.sql')).toContain('DROP COLUMN IF EXISTS monthly_run_limit');
    expect(findMigration('0029_queue_lease_and_webhook_budget_hardening.sql')).toContain('hopper_reap_expired_job_locks');
    expect(findMigration('0029_queue_lease_and_webhook_budget_hardening.sql')).toContain('hopper_job_dead_letters');
    expect(findMigration('0034_queue_processed_events_lease_and_recovery.sql')).toContain('hopper_complete_processed_event');
    expect(findMigration('0029_queue_lease_and_webhook_budget_hardening.sql')).toContain('hopper_begin_webhook_delivery');
    expect(findMigration('0030_global_budget_ledger_unique.sql')).toContain('uq_ai_budget_ledgers_global_active_period');
    expect(findMigration('0031_add_age_attestation.sql')).toContain('age_attested_at');
    expect(findMigration('0032_database_hardening_and_indexes.sql')).toContain('REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC');
    expect(findMigration('0032_database_hardening_and_indexes.sql')).toContain('idx_workspace_members_user_id');
    expect(findMigration('0032_database_hardening_and_indexes.sql')).toContain('ai_gateway_requests_runtime');
    expect(findMigration('0032_database_hardening_and_indexes.sql')).toContain('DROP INDEX IF EXISTS idx_signatures_repo_hash');
    expect(findMigration('0033_tenant_rls_hardening.sql')).toContain('repositories_insert_policy');
    expect(findMigration('0033_tenant_rls_hardening.sql')).toContain('trg_protect_user_profile_privileges');
    expect(findMigration('CREATE TABLE IF NOT EXISTS organizations')).toBeTruthy();
    expect(findMigration('CREATE INDEX CONCURRENTLY IF NOT EXISTS')).toContain('USING hnsw (embedding vector_cosine_ops)');
    expect(findMigration('CREATE INDEX CONCURRENTLY IF NOT EXISTS')).toContain('m = 16, ef_construction = 64');
    expect(findMigration('0003: GAP RECONCILIATION')).toBeTruthy();
    expect(findMigration('CREATE TABLE IF NOT EXISTS user_profiles')).toBeTruthy();
    expect(findMigration('0005_rls_policies.sql')).toContain('ROW LEVEL SECURITY');
    expect(findMigration('user_profiles_select_policy')).toBeTruthy();
    expect(findMigration('workspaces_select_policy')).toBeTruthy();
    expect(findMigration('0006_fix_rls_security_definer.sql')).toContain('SECURITY DEFINER');
    expect(findMigration('get_user_workspace_ids')).toBeTruthy();
    expect(findMigration('0007_link_workspace_organizations.sql')).toContain('workspace_id UUID REFERENCES workspaces(id)');
    expect(findMigration('0008_dedicated_runtime_role_and_rls_hardening.sql')).toContain('FORCE ROW LEVEL SECURITY');
    expect(findMigration('0009_ai_budget_controller_ledger.sql')).toContain('ai_budget_ledgers');
  });
});
