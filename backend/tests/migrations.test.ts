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
    // 29 migration files + 1 post-pass runtime-role credential probe (M4-01).
    expect(executed).toHaveLength(30);
    expect(executed[9]).toContain('hopper_job_queue');
    expect(executed[9]).toContain('hopper_claim_jobs');
    expect(executed[10]).toContain('0011_denormalize_workspace_id_and_leaf_rls.sql');
    expect(executed[10]).toContain('idx_failure_signatures_workspace_id');
    expect(executed[11]).toContain('0012_organization_ai_budget_ledgers.sql');
    expect(executed[11]).toContain('organization_ai_budget_settings');
    expect(executed[12]).toContain('0013_github_integration_and_rate_limiting.sql');
    expect(executed[12]).toContain('github_api_rate_limits');
    expect(executed[12]).toContain('github_integration_audit_events');
    expect(executed[12]).toContain('github_publication_attempts');
    expect(executed[13]).toContain('0014_ai_gateway_and_circuit_breakers.sql');
    expect(executed[13]).toContain('ai_gateway_requests');
    expect(executed[14]).toContain('0015_onboarding_guidance_state.sql');
    expect(executed[14]).toContain('user_onboarding_states');
    expect(executed[15]).toContain('0016_close_anonymous_access_and_cover_infrastructure_tables.sql');
    expect(executed[15]).toContain('hopper_job_queue ENABLE ROW LEVEL SECURITY');
    expect(executed[15]).toContain('REVOKE ALL ON ALL TABLES IN SCHEMA public');
    expect(executed[16]).toContain('workspace_audit_logs');
    expect(executed[16]).toContain('system_telemetry_events');
    expect(executed[16]).toContain('ENABLE ROW LEVEL SECURITY');
    expect(executed[17]).toContain('hopper_revoked_tokens');
    expect(executed[17]).toContain('FORCE ROW LEVEL SECURITY');
    expect(executed[18]).toContain('feedback_submissions');
    expect(executed[18]).toContain('security_reports');
    expect(executed[18]).toContain('hopper_notifications');
    expect(executed[19]).toContain('user_auth_identities');
    expect(executed[19]).toContain('email_verified');
    expect(executed[20]).toContain('0021_extended_operational_retention.sql');
    expect(executed[20]).toContain('hopper_prune_extended_records');
    expect(executed[20]).toContain('github_integration_audit_events');
    expect(executed[20]).toContain('hopper_job_dead_letters');
    expect(executed[21]).toContain('0022_runtime_role_credential_hardening.sql');
    expect(executed[21]).toContain('hopper_set_runtime_role_password');
    expect(executed[21]).toContain('PASSWORD NULL');
    expect(executed[22]).toContain('0023_operational_alert_state.sql');
    expect(executed[22]).toContain('hopper_alert_state');
    expect(executed[23]).toContain("rolname = 'hopper_app'");
    expect(executed[25]).toContain('0026_remove_payment_columns.sql');
    expect(executed[25]).toContain('DROP COLUMN IF EXISTS stripe_customer_id');
    expect(executed[25]).toContain('DROP COLUMN IF EXISTS stripe_subscription_id');
    expect(executed[26]).toContain('0027_webhook_delivery_state_machine.sql');
    expect(executed[26]).toContain('hopper_begin_webhook_delivery');
    expect(executed[26]).toContain('hopper_fail_webhook_delivery');
    expect(executed[26]).toContain('hopper_complete_webhook_delivery');
    expect(executed[26]).toContain('dead_lettered');
    expect(executed[27]).toContain('0028_drop_commercial_quota_columns.sql');
    expect(executed[27]).toContain('DROP COLUMN IF EXISTS monthly_run_limit');
    expect(executed[28]).toContain('0029_queue_lease_and_webhook_budget_hardening.sql');
    expect(executed[28]).toContain('hopper_reap_expired_job_locks');
    expect(executed[28]).toContain('hopper_job_dead_letters');
    expect(executed[28]).toContain('hopper_begin_webhook_delivery');
    expect(executed[13]).toContain('ai_circuit_breakers');
    expect(executed[0]).toContain('CREATE TABLE IF NOT EXISTS organizations');
    expect(executed[1]).toContain('CREATE INDEX CONCURRENTLY IF NOT EXISTS');
    expect(executed[1]).toContain('USING hnsw (embedding vector_cosine_ops)');
    expect(executed[1]).toContain('m = 16, ef_construction = 64');
    expect(executed[2]).toContain('0003: GAP RECONCILIATION');
    expect(executed[3]).toContain('CREATE TABLE IF NOT EXISTS user_profiles');
    expect(executed[4]).toContain('ROW LEVEL SECURITY');
    expect(executed[4]).toContain('user_profiles_select_policy');
    expect(executed[4]).toContain('workspaces_select_policy');
    expect(executed[5]).toContain('SECURITY DEFINER');
    expect(executed[5]).toContain('get_user_workspace_ids');
    expect(executed[6]).toContain('0007_link_workspace_organizations.sql');
    expect(executed[6]).toContain('workspace_id UUID REFERENCES workspaces(id)');
    expect(executed[7]).toContain('0008_dedicated_runtime_role_and_rls_hardening.sql');
    expect(executed[7]).toContain('FORCE ROW LEVEL SECURITY');
    expect(executed[8]).toContain('0009_ai_budget_controller_ledger.sql');
    expect(executed[8]).toContain('ai_budget_ledgers');
  });
});
