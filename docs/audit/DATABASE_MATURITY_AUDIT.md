# Hopper — Database Maturity Audit

> **Engine:** PostgreSQL 16 + `pgvector` (Docker locally, Supabase in production).
> **Verified against:** the local PostgreSQL 16 database with all migrations applied (`npm run migrate`), December 15, 2026.
> **Migrations:** `backend/supabase/migrations/0001…0021`.
> **Measured:** 38 tables in `public`, 130 indexes, 64 RLS policies, 54 foreign keys, 0 tables without RLS.

---

## 1. Migration inventory

| # | Migration | Purpose |
|---|---|---|
| 0001 | `initial_schema` | Core tables, outbox, signatures |
| 0002 | `hnsw_index` | `pgvector` HNSW index (cosine) |
| 0003 | `gap_reconciliation` | Missing columns/tables |
| 0004 | `workspace_tables` | Workspaces, members, invitations |
| 0005 | `rls_policies` | Initial RLS policies |
| 0006 | `fix_rls_security_definer` | `SECURITY DEFINER` helper functions |
| 0007 | `link_workspace_organizations` | Org↔workspace linkage |
| 0008 | `dedicated_runtime_role_and_rls_hardening` | `hopper_app` role, `FORCE RLS`, write policies |
| 0009 | `ai_budget_controller_ledger` | AI budget ledger + reservations |
| 0010 | `durable_queue_and_coordination` | Durable queue, dead letters, dedup, rate limits, locks, `SKIP LOCKED` functions |
| 0011 | `denormalize_workspace_id_and_leaf_rls` | `workspace_id` on leaf tables + triggers |
| 0012 | `organization_ai_budget_ledgers` | Org-scoped budgets |
| 0013 | `github_integration_and_rate_limiting` | GitHub rate limits, audit events, publication attempts |
| 0014 | `ai_gateway_and_circuit_breakers` | Gateway request log, circuit breakers |
| 0015 | `onboarding_guidance_state` | Per-user onboarding state |
| 0016 | `close_anonymous_access_and_cover_infrastructure_tables` | Revokes PostgREST grants, RLS on infrastructure tables |
| 0017 | `audit_logs_and_telemetry` | Audit logs, telemetry, bounded retention |
| 0018 | `revoked_sessions_and_security_hardening` | Revoked-session tracking and security hardening |
| 0019 | `feedback_and_security_disclosures` | Feedback, notifications, security disclosures |
| 0020 | `auth_identity_linking` | Verified auth identity linking |
| 0021 | `extended_operational_retention` | 90-day pruning for GitHub audit, dead letters, stale rate limits + indexes |

Ordering is enforced by the migrator; re-running `npm run migrate` is a no-op (verified). CI has a dedicated `Database Migration Validation` workflow that applies migrations to a fresh `pgvector/pgvector:pg16` service.

## 2. Schema and relational integrity

- Primary keys are UUID (`uuid-ossp` extension present).
- Foreign keys exist on tenant relationships; leaf tables (`failure_signatures`, `workflow_failures`, `diagnostic_reports`) carry a denormalised `workspace_id` maintained by triggers (`trg_populate_*_workspace_id`) so RLS needs no join.
- Queue uniqueness: `uq_hopper_job_queue_idempotency (queue_name, idempotency_key)`.
- Indexes: 130 total, including the HNSW vector index, queue readiness (`queue_name, priority DESC, available_at`), lock expiry, per-tenant lookup paths, and the `0021` retention indexes.
- `CHECK` constraints exist for status columns (queue status, publication status). `workspace_members.role` is constrained by a `CHECK` and membership uniqueness by a unique constraint, both present since `0004`; the earlier audit item was stale.

**Gaps:** no measured query plans at production scale; no per-tenant storage quotas.

## 3. Tenant isolation

| Layer | Control | Verified |
|---|---|---|
| RLS enabled | 38/38 public tables | yes (`pg_class.relrowsecurity`) |
| `FORCE ROW LEVEL SECURITY` | tenant tables (0008) | yes |
| Denormalised tenant key | leaf tables + triggers | yes |
| Membership helpers | `get_user_workspace_ids`, `is_workspace_member/admin/owner` (`SECURITY DEFINER`, fixed `search_path`) | yes |
| PostgREST exposure | `anon`/`authenticated` revoked (0016) | yes — `SET ROLE anon` returns `42501` |
| Runtime role | `hopper_app` (`NOSUPERUSER`, `NOBYPASSRLS`) with explicit grants | yes |
| API-level checks | `requireWorkspaceRole`, repository scoping | yes (`security-tenant-isolation.test.ts`, `authorization-matrix.test.ts`) |

**Critical finding fixed:** the six infrastructure tables had no RLS and the tenant policies' `auth.uid() IS NULL` escape matched anonymous PostgREST traffic. See `SECURITY_AUDIT.md` SEC-001 for the before/after runtime proof.

**Honest limit:** application tests connect as `postgres` (superuser, bypasses RLS), so they prove the API guard, not RLS. RLS behaviour was proven separately with `SET ROLE` probes and is now guarded by `rls-coverage.test.ts`. Runtime-role probes with a JWT claim show cross-tenant assigned rows are blocked, but pooled API queries do not set that claim; API authorization remains the primary boundary (SEC-011).

## 4. Transaction safety

| Path | Mechanism | Assessment |
|---|---|---|
| Job claim | `hopper_claim_jobs` — `SELECT … FOR UPDATE SKIP LOCKED` + lock token | String |
| Lock expiry | `hopper_reap_expired_job_locks` | String |
| Webhook dedup | `hopper_claim_webhook_delivery` — single insert, unique key | String |
| Rate limiting | `hopper_consume_rate_limit` — atomic upsert | String |
| Diagnosis coalescing | `hopper_acquire_diagnosis_lock` / `release_diagnosis_lock` with TTL | String |
| Consumer idempotency | `hopper_claim_processed_event` / `release_processed_event` | String |
| AI budget | reservation ledger + org settings, checked before spend | String (`ai-budget-controller.test.ts`) |
| Billing | Stripe webhook → org plan update | `stripe-billing.test.ts`, `billing-security.test.ts` |

Claim-based work is safe under concurrency because the claim and the lock are one statement. Remaining risk: long-running diagnosis exceeding the lock TTL can be re-claimed (at-least-once acceptable; sticky-comment upsert is idempotent).

## 5. Migration reliability

- Forward-only, timestamp/sequence ordered, idempotent (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`, guarded `DO $$` blocks).
- `0016` is fully guarded: role blocks are skipped when `anon`/`authenticated`/`hopper_app` do not exist, so local and CI databases behave identically.
- Re-running `npm run migrate` after 0016 produced no changes (verified).
- **No rollback scripts.** Recovery is forward-fix only. An explicit failed-migration recovery drill was not executed; the migrator applies each file in order and reports the failing file.

## 6. Performance

Measured configuration only — no production workload was available.

| Query path | Index / plan basis |
|---|---|
| Repository list per workspace | `repositories(workspace_id)` + RLS predicate on the same column |
| Failures per repository | `workflow_failures(repository_id, created_at)` path |
| Signature lookup | unique signature hash + workspace index |
| Diagnosis history | `diagnostic_reports(workspace_id, created_at)` |
| Queue claim | `idx_hopper_job_queue_ready (queue_name, priority DESC, available_at)` |
| Dead letters | `idx_hopper_job_dead_letters_created` |
| Semantic cache | HNSW cosine (`m=16`, `ef_construction=64`) |

**Not measured:** `EXPLAIN` plans on production-sized data, connection-pool saturation, vector recall at scale. `performance-benchmark.test.ts` exercises in-process timings, not the database. Recorded as P1/P2 work.

## 7. Lifecycle and operations

| Concern | Current state |
|---|---|
| Backups | Platform-provided (Supabase). No repository-level backup schedule; production PITR **NOT VERIFIED**. |
| Restore testing | Local disposable `pg_dump`/`pg_restore` drill passed December 15, 2026: 202 ms dump, 531 ms restore, 594,328 bytes, 38 tables, 38 RLS-enabled, `pgvector` and `hopper_prune_extended_records` present. Recorded in `docs/operations/OPERATIONAL_RUNBOOK.md` §5. |
| PITR | Platform capability; not configured/verified here. |
| Retention | `hopper_prune_queue_coordination(24h)` prunes coordination rows; `0017`/`0021` add bounded 90-day pruning for AI gateway requests, GitHub audit events, dead letters, and stale rate limits, invoked by the cron drain. |
| Deletion | Workspace/org deletion cascades; user-profile deletion path exists but no GDPR export/erase runbook. |
| Connection pooling | `DB_POOL_MAX=10`; production uses the Supabase pooler. No exhaustion test. |
| Audit trail | `github_integration_audit_events`; no general security audit log. |

**Objectives:** RPO ≤ 24 h with daily backups + PITR; RTO ≤ 1 h; restore drill quarterly; retention 90 days for AI request logs and operational audit rows. Retention is implemented; production PITR and RTO under production volume remain unverified.

## 8. Verdict

**M3 (Controlled).** The schema is relational, indexed, migration-validated in CI, has complete RLS coverage with anonymous PostgREST access removed, bounded retention, and a proven local restore procedure. It is **not** M4: production PITR/RTO are unverified, no production query plans were measured, and GDPR export/erase is not implemented.
