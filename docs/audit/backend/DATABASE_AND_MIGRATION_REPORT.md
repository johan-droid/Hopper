# Hopper Database & Migration Report

**Engine:** PostgreSQL **16.16** with `pgvector` **1.0.0**  
**Branch:** `audit/backend-deep-inspection`  
**Date:** 2026-12-22  
**Migration Range:** `0001`–`0034` (`33` transactional migrations + non-transactional `0002_hnsw_index.sql`)

---

## 1. Historical Migration Integrity
- **Zero modifications to historical migrations `0001`–`0031`:** Verified empty `git diff --stat f4d3796..HEAD -- backend/supabase/migrations/00[0-2]* backend/supabase/migrations/003[0-1]*`.
- **Three forward-only, idempotent migrations added on this branch:**
  1. `0032_database_hardening_and_indexes.sql` (Phase 03):
     - Revokes `ALL` from `PUBLIC`, `anon`, and `authenticated` on all Hopper custom functions in `public` + locks `ALTER DEFAULT PRIVILEGES` (`BE-017`).
     - Re-grants `EXECUTE` to `hopper_app` on runtime functions (excluding owner-only `hopper_set_runtime_role_password`).
     - Adds `FOR ALL TO hopper_app` write policies for system tables `ai_gateway_requests` and `ai_circuit_breakers` (`BE-018` partial mitigation).
     - Adds 7 hot FK/lookup indexes (`workspace_members(user_id)`, `workspaces(owner_id)`, `failure_signatures(signature_hash)`, `user_profiles(current_workspace_id)`, `workspace_sync_states(user_profile_id)`, `feedback_submissions(workspace_id)`, `user_onboarding_states(workspace_id)`) and drops 2 duplicate indexes (`idx_signatures_repo_hash`, `idx_hopper_job_dead_letters_created_at`) (`BE-021`).
  2. `0033_tenant_rls_hardening.sql` (Phase 05):
     - Tightens `repositories_insert_policy` and `repositories_update_policy` so `workspace_id IS NULL` requires membership/admin rights on the parent `organizations.workspace_id` (`BE-023`).
     - Adds `BEFORE UPDATE` trigger `trg_protect_user_profile_privileges` blocking edits to `role`, `is_feedback_admin`, and `is_security_reviewer` when `request.jwt.claim.sub` is non-empty (`BE-023`).
  3. `0034_queue_processed_events_lease_and_recovery.sql` (Phase 08):
     - Adds `status ('in_flight'|'completed')` and `lease_expires_at` to `hopper_processed_events`.
     - Updates `hopper_claim_processed_event()` to insert `in_flight` with a 10m lease (reclaimable if expired), adds `hopper_complete_processed_event()`, and updates `hopper_reap_expired_job_locks()` to delete `in_flight` claims for reaped jobs while preserving `completed` rows (`BE-039`).
     - Preserves `BE-017` ACL lock-down on all updated/new functions.

## 2. Connection Pooling, TLS & Serverless Sizing (`backend/src/db/client.ts`)
- **Role separation:** Runtime uses `DATABASE_URL` (pooled least-privilege `hopper_app` in production; rejects missing `DATABASE_URL` in production without falling back to `DIRECT_URL`). Migrations use `DIRECT_URL` (required in production).
- **TLS enforcement:** Production rejects `disable`/`allow`/`prefer`/`no-verify`/`rejectUnauthorized=false` on non-loopback hosts and embeds Supabase Root 2021 CA (`SUPABASE_ROOT_2021_CA_PEM`) for `*.supabase.{co,com}` hosts.
- **Bounded pool defaults:** `max: 10` (clamped `1..50` via `DB_POOL_MAX`), `connectionTimeoutMillis: 10_000` (`1s..60s`), `statement_timeout: 15_000` (`1s..120s`), `query_timeout: 15_000`, `idleTimeoutMillis: 30_000`, `idle_in_transaction_session_timeout: 30_000`.
- **Safe transaction cleanup (`BE-011`):** `withTransaction()`, `withTenantContext()`, and `withWorkspaceContext()` wrap `ROLLBACK` in `try/catch` and pass rollback errors to `client.release(releaseErr)` so poisoned sockets are destroyed instead of returned to the pool.
- **Migrator safety (`BE-019`):** Pre-flight validates `HOPPER_APP_PASSWORD.length >= 16` before running DDL; on live-pool failure clears `ALTER ROLE hopper_app PASSWORD NULL`.

## 3. Verification Matrix & Recovery Drills
| Check | Result | Evidence |
|---|---|---|
| Live `hopper-postgres` schema | **PASS** | 40 `public` tables, 40/40 RLS enabled, 29/40 `FORCE RLS`, 140 indexes (+7/−2), 69 RLS policies, `pgvector` 1.0.0 |
| `migrations.test.ts` | **PASS** | `33` transactional migrations verified |
| `rls-coverage.test.ts` | **PASS** | 0 `anon`/`authenticated` table grants, 0 `PUBLIC`/`anon`/`authenticated` custom function `EXECUTE`, `BE-017`/`BE-018`/`BE-023` green |
| Fresh ephemeral PG16 w/ Supabase roles | **PASS** | `0001–0031` applied in `199ms` |
| Repeat idempotency | **PASS** | Ephemeral `162ms`; `0034` applied twice cleanly (`NOTICE: already exists`) |
| Concurrent 2× migrator | **PASS** | Advisory lock serialized cleanly (`323ms`) |
| Rollback, termination & restart | **PASS** | `0` rows on rollback; `pg_terminate_backend` (`57P01`) pool recovered; restart retained `40` tables, `40` RLS, HNSW `indisvalid=t` |
| `pg_dump -Fc` → `pg_restore` parity | **PASS** | `40/40` tables, `40/40` RLS, `135/135` indexes, `67/67` policies, `155/155` procs, `vector` ext (Phase 03 baseline) |
| Vanilla PG16 w/o Supabase roles | **KNOWN (`BE-019`)** | Fails at `0022` (`role "anon" does not exist`) unless `scripts/ci/bootstrap-pg-roles.mjs` runs first |

## 4. Open Database Items
- `BE-018`: Tenant-table `withTenantContext()` wiring deferred (RLS intentionally kept strict).
- `BE-INFO-03`: No `schema_migrations` ledger table (all migrations are forward-only & idempotent).
- `BE-INFO-11`: Set `AUTO_MIGRATE=false` in production containers so migrations run strictly in CI/deploy via `DIRECT_URL`.
- `BE-INFO-14`–`18`: Narrow `0029` webhook `dead_lettered` `WHERE` clause, `0002` HNSW non-tx build, asymmetric `ai_cost_reservations_modify` / missing CHECKs, global HNSW post-filter by `repo_id`, 15 low-traffic FKs & `bpchar` vs `::text` casts.
- **Production Supabase PITR:** **UNVERIFIED / BLOCKED** on operator project access.
