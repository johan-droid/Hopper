# Hopper Backend Architecture Map, Discovery Inventory & Inspection Plan

**Branch:** `audit/backend-deep-inspection`  
**Phase:** 01 — Complete Backend Discovery (zero business-logic modifications)  
**Date:** 2026-12-22

---

## 1. Repository Baseline & Runtime Topology

- **Backend source:** **118 TypeScript files · 27,168 LOC** (`backend/src/`)
- **Backend tests:** **69 `.ts` files** (`backend/tests/` — **68 Vitest suites** + 1 fixture file `smoke/fixtures/github-payloads.ts`)
- **Runtime dependencies (`backend/package.json`):** `commander`, `dotenv`, `express`, `pg`, `zod` (5 total; no Redis, BullMQ, Cloudflare, or billing packages)
- **Migrations (`backend/supabase/migrations/`):** **31 forward-only SQL files** (`0001`–`0031`), **40 `public` tables** (+ `auth.users`), **40/40 RLS enabled**, **135 indexes**, **67 RLS policies**, **0 migration-tracking tables**
- **Actual migrator behavior (`backend/src/db/migrator.ts`):** Acquires `pg_advisory_lock(hashtext('hopper_schema_migrations'))`, iterates every `.sql` file in sorted order, wraps each file in `BEGIN`/`COMMIT` unless it contains `CREATE INDEX CONCURRENTLY`, then runs `ensureRuntimeRoleCredential()` (`HOPPER_APP_PASSWORD`). Re-applies all 31 idempotent files on every run.

### Application Entry Points
1. **HTTP API Server (local & Vercel container):** `backend/src/server/index.ts` → `createApp()` in `backend/src/server/app.ts` (`vercel.json` routes `/api/(.*)` and `/auth` to `services.backend` running `CMD node dist/server/index.js`).
2. **Scheduled Production Queue Drain:** `vercel.json` `schedules.queue-drain` (`*/15 * * * *`) POSTs `/api/cron/queue-drain` (`backend/src/server/routes/cron.ts`).
3. **Local Polling Worker:** `backend/src/workers/worker-entry.ts` → `backend/src/workers/index.ts` (`npm run worker`, supports `--once`).
4. **CLI & Lifecycle Runner:** `backend/src/cli/hopper.ts` (`doctor`, `migrate`, `simulate`, `lifecycle`) → `backend/src/cli/lifecycle.ts`.
5. **Package Library Entry:** `backend/src/index.ts`.

---

## 2. Complete Backend Directory Map (`backend/src/`)

| Subsystem | Files | LOC | Responsibility |
|---|---:|---:|---|
| `cli/` | 2 | 498 | CLI commands (`hopper.ts`) & 8-stage SDLC runner (`lifecycle.ts`) |
| `db/` (core) | 4 | 862 | Pool/TLS/tx helpers (`client.ts`), `index.ts`, `migrator.ts`, `supabase-ca.ts`, `types.ts` |
| `db/repositories/` | 12 | 3,904 | Data access for diagnostic reports, failure signatures, feedback, notifications, onboarding, orgs, repos, security reports, user profiles, workflow failures, workspaces, workspace sync |
| `engine/` | 11 | 1,525 | `HopperEngine` facade + context, diagnosis, ingestion, integration, intelligence, normalization, observability, workflow, types, `tasks/task-lifecycle.ts` (unreferenced by `src/`) |
| `lib/ai/` | 23 | 5,976 | `diagnose.ts`, `budget-controller.ts`, `embeddings.ts`, `diagnosis/*` (5 files), `gateway/*` (15 files: contracts, gateway, registries, router, orchestration, Groq/NIM/OpenAI-compatible adapters, bulkhead, circuit breaker, retry, health, telemetry, quota manager) |
| `lib/feedback/` | 2 | 217 | `attachment-validator.ts` (magic-byte PNG/JPEG/WEBP), `role-guards.ts` |
| `lib/github/` | 7 | 3,053 | `api-client.ts`, `app-auth.ts`, `log-fetcher.ts`, `pr-reporter.ts`, `rate-limiter.ts`, `sync-service.ts`, `user-auth.ts` |
| `lib/moat/` | 1 | 140 | `flakiness-engine.ts` |
| `lib/observability/` | 3 | 691 | `alert-dispatch.ts`, `http-metrics.ts`, `metrics-snapshot.ts` |
| `lib/parser/` | 5 | 452 | `ansi-stripper.ts`, `ci-log-pipeline.ts`, `fingerprinter.ts`, `log-slicer.ts`, `secret-scrubber.ts` |
| `lib/security/` | 3 | 385 | `credential-crypto.ts`, `session-revocation.ts`, `ssrf-guard.ts` |
| `lib/telemetry/` | 1 | 202 | `event-recorder.ts` |
| `lib/workspaces/` | 1 | 49 | `active-workspace.ts` |
| `queue/` | 6 | 1,802 | `ci-queue.ts`, `consumer.ts`, `coordination.ts`, `index.ts`, `job-store.ts`, `types.ts` |
| `server/` (core) | 2 | 568 | `app.ts`, `index.ts` |
| `server/middleware/` | 6 | 858 | `auth.ts`, `error-handler.ts`, `rbac.ts`, `request-hardening.ts`, `security.ts`, `tenant-access.ts` |
| `server/routes/` | 19 | 4,487 | All 19 mounted Express routers |
| `workers/` | 5 | 737 | `index.ts`, `worker-entry.ts`, `github-sync.processor.ts`, `slack-alert.processor.ts`, `workflow-job.processor.ts` |

*(Plus `backend/src/index.ts`: 21 LOC. Total: 118 files, 27,168 LOC.)*

---

## 3. Execution-Flow Diagram

```mermaid
flowchart TD
  GH["GitHub Actions / Webhooks"] -->|"POST /api/webhooks/github (HMAC-SHA256)"| WH["routes/webhooks.ts"]
  CRON["Vercel Cron (*/15)"] -->|"POST /api/cron/queue-drain (CRON_SECRET)"| CR["routes/cron.ts"]
  WEB["Next.js Frontend"] -->|"HTTP/Cookie or Bearer JWT"| APP["server/app.ts"]

  APP --> SEC["securityHeaders -> RequestID/CORS -> json(rawBody) -> sanitizePrototype -> csrfOrigin -> rateLimit"]
  SEC --> ROUTES["19 Express Routers"]
  ROUTES --> AUTH["middleware/auth.ts + tenant-access.ts / rbac.ts / role-guards.ts"]
  AUTH --> REPOS["12 Repositories (db/repositories/*)"]
  REPOS --> PG[("PostgreSQL 16 + pgvector (40 public tables, RLS)")]

  WH -->|"beginWebhookDelivery"| COORD["queue/coordination.ts"]
  WH -->|"enqueueWorkflowJob"| JS["queue/job-store.ts (hopper_job_queue)"]
  JS --> PG
  COORD --> PG

  CR -->|"reapExpired + drainQueue"| CONS["queue/consumer.ts"]
  LOCAL["workers/worker-entry.ts"] -->|"runWorkerOnce"| CONS
  CONS --> PROC["workflow-job / github-sync / slack-alert processors"]
  PROC --> ENG["engine/index.ts (HopperEngine)"]
  ENG --> PIPE["parser/ci-log-pipeline.ts (strip -> scrub -> slice -> fingerprint)"]
  PIPE --> AI["lib/ai/diagnose.ts -> gateway/ -> Groq / NIM / Anthropic / OpenAI / fallback"]
  ENG --> GHAPI["lib/github/api-client.ts -> GitHub REST API"]
  ENG --> REPOS
```

---

## 4. Import & Dependency Analysis

### Verified Circular Dependencies (8 cycles)
1. `lib/ai/diagnose.ts` ↔ `lib/ai/diagnosis/deterministic-fallback.ts`
2. `lib/ai/diagnose.ts` ↔ `lib/ai/diagnosis/grounding-validator.ts`
3. `lib/ai/diagnose.ts` ↔ `lib/ai/diagnosis/prompt-builder.ts`
4. `lib/ai/diagnose.ts` ↔ `lib/ai/diagnosis/provider-runner.ts`
5. `lib/ai/diagnose.ts` → `provider-runner.ts` → `gateway/gateway.ts` → `gateway/task-registry.ts`
6. `lib/ai/diagnose.ts` → `provider-runner.ts` → `orchestration/agent-orchestrator.ts`
7. `lib/ai/diagnose.ts` → `provider-runner.ts` → `orchestration/agent-orchestrator.ts` → `orchestration/output-validator.ts`
8. `lib/github/api-client.ts` ↔ `lib/github/app-auth.ts` (uses dynamic `await import('./app-auth.js')` at `api-client.ts:147`)

*Root cause of cycles 1–7:* `lib/ai/diagnose.ts` acts as both type/schema definition host (`DiagnosisOutput`, `DiagnosisContext`) and orchestrator facade importing `diagnosis/*` and `gateway/*`. Extracting shared types into a leaf module (future cleanup, not changed in Phase 01) eliminates all 7 AI cycles cleanly.

### Unreferenced Source Files (not imported by any `backend/src/` file)
- `cli/hopper.ts` — CLI entrypoint (valid)
- `index.ts` — Package root export entrypoint (valid)
- `workers/worker-entry.ts` — Local worker entrypoint (valid)
- **`engine/tasks/task-lifecycle.ts`** — Referenced only by `backend/tests/task-lifecycle.test.ts` (not wired into production runtime paths)

### External Service Integrations
- **GitHub REST & OAuth:** `https://api.github.com`, `https://github.com`, `https://avatars.githubusercontent.com` (`api-client.ts`, `app-auth.ts`, `log-fetcher.ts`, `pr-reporter.ts`, `sync-service.ts`, `user-auth.ts`).
- **AI Providers:** Groq (`https://api.groq.com`), NVIDIA NIM (`https://integrate.api.nvidia.com`), Anthropic (`https://api.anthropic.com`), OpenAI (`https://api.openai.com` — chat + embeddings).
- **Alert Webhooks:** Slack (`hooks.slack.com`), Discord (`discord.com`, `discordapp.com`), generic `ALERT_WEBHOOK_URL` (`slack-alert.processor.ts`, `alert-dispatch.ts`).
- **Database:** Supabase / PostgreSQL 16 + `pgvector` (`db/client.ts`, `db/supabase-ca.ts`).

---

## 5. API-to-Database Traceability Matrix

| Route Group | Endpoints | Auth / Role Middleware | Primary Repositories / Services | Database Tables Accessed |
|---|---|---|---|---|
| `/api/health` | `GET /` | Public | `checkDatabaseHealth`, `checkCoordinationHealth`, `checkQueueHealth` | `pg_extension`, `hopper_job_queue`, `hopper_job_dead_letters` |
| `/api/auth` | `GET /github`, `GET /github/callback`, `POST /github/token`, `POST /logout`, `POST /dev-login`, `POST /age-attestation`, `GET /session`, `GET /me`, `POST /supabase/sync`, `GET /sync-status`, `POST /sync` | OAuth state + replay claim / `optionalAuth` / `requireAuth` | `UserProfileRepo`, `WorkspaceRepo`, `WorkspaceSyncRepo`, `GitHubSyncService`, `session-revocation` | `auth.users`, `user_profiles`, `user_auth_identities`, `workspaces`, `workspace_members`, `workspace_sync_states`, `hopper_revoked_tokens`, `hopper_webhook_deliveries`, `hopper_job_queue` |
| `/api/webhooks` | `POST /github` | HMAC-SHA256 + `beginWebhookDelivery` | `GitHubSyncService`, `OrgRepo`, `RepoRepo`, `ci-queue` | `hopper_webhook_deliveries`, `hopper_rate_limits` (fn), `organizations`, `repositories`, `github_integration_audit_events`, `hopper_job_queue` |
| `/api/cron` | `ALL /queue-drain`, `ALL /alert-dispatch` | `Bearer CRON_SECRET` | `drainQueue`, `pruneCoordination`, `alert-dispatch` | `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_alert_state`, `system_telemetry_events`, `hopper_revoked_tokens` |
| `/api/metrics` | `GET /` | `Bearer METRICS_TOKEN \|\| CRON_SECRET` | `buildMetricsSnapshot`, `getAlertDeliveryHealth` | `hopper_job_queue`, `hopper_job_dead_letters`, `ai_gateway_requests`, `ai_circuit_breakers`, `ai_budget_ledgers`, `hopper_alert_state` |
| `/api/diagnose` | `GET /history`, `POST /adhoc` | `requireAuth` + per-user RL on `/adhoc` | `DiagnosticReportRepo`, `WorkspaceRepo`, `OrgRepo`, `normalizeFailureLog`, `synthesizeDiagnosis` | `diagnostic_reports`, `workflow_failures`, `failure_signatures`, `workspaces`, `organizations`, `ai_budget_ledgers`, `ai_cost_reservations`, `ai_gateway_requests`, `system_telemetry_events` |
| `/api/dashboard` | `GET /:orgSlug` | `requireAuth` + `canAccessOrganization` | `OrgRepo`, `RepoRepo`, `FailureSigRepo` | `organizations`, `repositories`, `failure_signatures`, `workflow_failures` |
| `/api/signatures` | `GET /:id` | `requireAuth` + `canAccessRepository` / hash scope | `FailureSigRepo`, `RepoRepo` | `failure_signatures`, `workflow_failures`, `repositories`, `organizations` |
| `/api/failures` | `GET /:failureId` | `requireAuth` + `canAccessRepository` | `WorkflowFailureRepo`, `RepoRepo`, `FailureSigRepo`, `DiagnosticReportRepo` | `workflow_failures`, `repositories`, `failure_signatures`, `diagnostic_reports` |
| `/api/repositories` | `GET /`, `POST /:repoId/link-workspace`, `GET /:repoId/failures` | `requireAuth` + tenant/owner/admin check | `RepoRepo`, `WorkflowFailureRepo`, `OrgRepo`, `WorkspaceRepo` | `repositories`, `workflow_failures`, `organizations`, `workspaces`, `workspace_audit_logs` |
| `/api/organizations` | `GET /` | `requireAuth` + `canAccessWorkspace` | `OrgRepo`, `WorkspaceRepo` | `organizations`, `workspaces`, `workspace_members` |
| `/api/workspaces` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id`, `GET/POST /:id/members`, `PATCH/DELETE /:id/members/:userId`, `GET /:id/organizations`, `POST /:id/organizations/link`, `GET /:id/repositories` | `requireAuth` + `requireWorkspaceRole` | `WorkspaceRepo`, `OrgRepo`, `RepoRepo`, `UserProfileRepo` | `workspaces`, `workspace_members`, `organizations`, `repositories`, `workspace_audit_logs` |
| `/api/user` | `GET /profile`, `PUT /profile`, `PATCH /profile/workspace` | `requireAuth` | `UserProfileRepo`, `WorkspaceRepo` | `user_profiles`, `workspaces`, `workspace_members`, `workspace_audit_logs`, `system_telemetry_events` |
| `/api/onboarding` | `GET /`, `PUT /`, `POST /reset` | `requireAuth` + membership check | `OnboardingRepo`, `WorkspaceRepo` | `user_onboarding_states`, `workspaces`, `workspace_members` |
| `/api/telemetry` | `GET /overview`, `GET /audit-logs` | `requireAuth` + `owner`/`admin` on audit-logs | Direct `db.query` + `WorkspaceRepo` | `hopper_job_queue`, `hopper_job_dead_letters`, `ai_gateway_requests`, `ai_circuit_breakers`, `repositories`, `workflow_failures`, `diagnostic_reports`, `system_telemetry_events`, `workspace_audit_logs` |
| `/api/feedback` | `GET /capabilities`, `POST /`, `GET /`, `GET /:id`, `POST /:id/messages`, `POST/GET /:id/attachments` | `requireAuth` + owner/admin + RL | `FeedbackRepo`, `NotificationsRepo`, `attachment-validator` | `feedback_submissions`, `feedback_messages`, `feedback_attachments`, `feedback_status_history`, `feedback_audit_events`, `hopper_notifications` |
| `/api/admin/feedback` | `GET /analytics`, `GET /`, `GET /:id`, `PATCH /:id`, `POST /:id/assign`, `POST /:id/messages` | `requireAuth` + `requireFeedbackAdmin` | `FeedbackRepo`, `NotificationsRepo` | `feedback_*`, `hopper_notifications` |
| `/api/security-reports` | `POST /`, `GET /`, `GET /:id`, `POST /:id/messages`, `POST/GET /:id/attachments` | `requireAuth` + reporter/reviewer + RL | `SecurityReportRepo`, `NotificationsRepo`, `credential-crypto` | `security_reports`, `security_report_messages`, `security_report_attachments`, `feedback_audit_events`, `hopper_notifications` |
| `/api/admin/security-reports` | `GET /`, `GET /:id`, `PATCH /:id`, `POST /:id/messages`, `GET /:id/attachments/:attachmentId` | `requireAuth` + `requireSecurityReviewer` | `SecurityReportRepo`, `NotificationsRepo` | `security_reports`, `security_report_messages`, `security_report_attachments`, `feedback_audit_events`, `hopper_notifications` |
| `/api/notifications` | `GET /`, `PATCH /:id/read`, `POST /read-all` | `requireAuth` (`userProfileId` scoped) | `NotificationsRepo` | `hopper_notifications` |

*(Also in `app.ts`: `GET /auth` redirects to `/api/auth/github/callback`; `GET /` redirects browsers to `FRONTEND_URL` or returns JSON service metadata; `USE /api` returns 404 envelope.)*

---

## 6. Database Table Inventory & Unreferenced Tables

- **40 `public` tables** created across migrations `0001`–`0031` (+ `auth.users` created in `0004`):
  - Core CI (`0001`): `organizations`, `repositories`, `failure_signatures`, `workflow_failures`, `diagnostic_reports`
  - Workspaces/Auth (`0004`, `0020`, `0024`): `user_profiles`, `workspaces`, `workspace_members`, `workspace_invitations`, `user_auth_identities`, `workspace_sync_states`
  - AI Budget & Gateway (`0009`, `0012`, `0014`): `ai_budget_ledgers`, `ai_cost_reservations`, `organization_ai_budget_settings`, `ai_gateway_requests`, `ai_circuit_breakers`
  - Queue & Coordination (`0010`): `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_webhook_deliveries`, `hopper_rate_limits`, `hopper_diagnosis_locks`, `hopper_processed_events`
  - GitHub Integration (`0013`): `github_api_rate_limits`, `github_integration_audit_events`, `github_publication_attempts`
  - Onboarding, Telemetry, Alerts, Revocation (`0015`, `0017`, `0018`, `0023`): `user_onboarding_states`, `workspace_audit_logs`, `system_telemetry_events`, `hopper_revoked_tokens`, `hopper_alert_state`
  - Feedback & Security Disclosures (`0019`): `feedback_submissions`, `feedback_messages`, `feedback_attachments`, `feedback_assignments`, `feedback_status_history`, `security_reports`, `security_report_messages`, `security_report_attachments`, `feedback_audit_events`, `hopper_notifications`
- **Direct SQL access check:**
  - `hopper_diagnosis_locks` & `hopper_rate_limits`: accessed indirectly via PL/pgSQL functions (`hopper_acquire_diagnosis_lock`, `hopper_consume_rate_limit`, etc.) — **active**.
  - **`workspace_invitations` (`0004`):** zero references anywhere in `backend/src`, `backend/tests`, or `frontend/src` — **unused dead schema table**.

---

## 7. Environment Variable Inventory & Drift

- **57 distinct `process.env.<KEY>` variables** read directly in `backend/src/` (plus dynamic `envAllowlistContains` reads of `HOPPER_FEEDBACK_ADMIN_USER_IDS` and `HOPPER_SECURITY_REVIEWER_USER_IDS`, and `env.<KEY>` reads in AI gateway).
- **In `backend/src/` (or runtime) but missing from `.env.example` (20):**
  `AI_API_KEY`, `ALERT_AI_FAILURE_RATE`, `ALERT_API_P95_MS`, `ALERT_COOLDOWN_CRITICAL_MS`, `ALERT_COOLDOWN_WARNING_MS`, `ALERT_HTTP_5XX_RATE`, `ALERT_HTTP_MIN_SAMPLES`, `ALERT_QUEUE_AGE_SECONDS`, `ALERT_QUEUE_DEPTH`, `AUTO_MIGRATE`, `DB_CONNECTION_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `HOPPER_ENCRYPTION_KEY_ID`, `HOPPER_ENCRYPTION_PREVIOUS_KEYS`, `HOPPER_FEEDBACK_ADMIN_USER_IDS`, `HOPPER_SECURITY_REVIEWER_USER_IDS`, `INTERNAL_SERVICE_KEY`, `SLACK_ALERT_THRESHOLD`.
- **In `.env.example` but zero references in `backend/src/` (8):**
  `AI_ENABLE_PROVIDER_TELEMETRY`, `AI_MAX_ORCHESTRATION_STEPS`, `AI_MAX_TOKENS_PER_TASK`, `AI_MAX_TOOL_CALLS`, `AI_MONTHLY_BUDGET_USD`, `AUTO_RETRY_POLICY_ENABLED`, `EMBEDDING_MODEL`, `QUEUE_TRANSPORT`.

---

## 8. Documentation vs Implementation Drift & Prior Audit Comparison

| Document | Documented Claim | Actual Verified State |
|---|---|---|
| `AGENTS.md` | `0001..0021`, `54 test files / 385 tests` | **`0001..0031` (31 migrations)**, **68 test files / 496 tests** |
| `README.md` | Mixes `0031`, `0001–0025`, `0001–0021` | **31 migrations (`0001`–`0031`)** |
| `docs/architecture/DATA_MODEL.md` | Stops at `0021` | Missing `0022`–`0031` |
| `docs/audit/DATABASE_MATURITY_AUDIT.md` | 38 tables, 130 indexes, 64 RLS policies (`0001..0021`) | **40 `public` tables, 135 indexes, 67 RLS policies (`0001..0031`)** |
| `docs/audit/FRONTEND_UX_ACCESSIBILITY_AUDIT.md` | References `billing` settings & `pricing` landing | Removed by migrations `0026`/`0028` (free product) |
| `docs/audit/SECURITY_AUDIT.md` & `M4_PRODUCTION_ASSURANCE_REPORT.md` | Baseline `a7cf5721` | Missed `BE-001` (Critical username role escalation), `BE-002`, `BE-003`, `BE-004` — all fixed in `9676d7d` |

---

## 9. Technical Debt Register (Discovery Summary)

1. **TD-01 (High maintenance):** 7 AI circular import cycles through `lib/ai/diagnose.ts` (extract shared schema/types leaf module).
2. **TD-02 (Medium):** 8 unused env vars in `.env.example` + 20 undocumented runtime env vars in `backend/src/`.
3. **TD-03 (Low):** Unused table `workspace_invitations` (`0004`) and unused runtime module `engine/tasks/task-lifecycle.ts`.
4. **TD-04 (Low):** `db/migrator.ts` lacks a `schema_migrations` tracking table (re-runs all 31 SQL files per invocation).
5. **TD-05 (Low):** Dynamic import cycle `lib/github/api-client.ts` ↔ `lib/github/app-auth.ts`.
6. **TD-06 (Low):** Stale migration/test counts in `AGENTS.md`, `README.md`, and `docs/architecture/DATA_MODEL.md`.

---

## 10. Prioritized Inspection Plan (Phase 02+)

1. **Priority 1 — AI Gateway & Budget Controller** (`lib/ai/gateway/*`, `lib/ai/budget-controller.ts`, `lib/ai/diagnosis/*` — 5,976 LOC, largest subsystem; verify budget ledger atomicity, provider timeout/failover bounds, prompt injection/grounding edge cases, and resolve `TD-01` cycle plan).
2. **Priority 2 — Core Engine & Slack Processor** (`engine/index.ts`, `engine/*`, `workers/processors/slack-alert.processor.ts` — verify `BE-INFO-08` flakiness overwrite, `engine/` vs `lib/` duplication, and matrix coalescing).
3. **Priority 3 — Feedback & Security Disclosure Repositories** (`feedback.repository.ts` 855 LOC, `security-report.repository.ts` 786 LOC — deep SQL audit for any remaining scoping/audit/encryption edge cases).
4. **Priority 4 — Migration & RLS Deep Audit** (`0022`–`0031` delta audit + PL/pgSQL function `SECURITY DEFINER` `search_path` checks + `workspace_invitations` deprecation decision).
5. **Priority 5 — Configuration, Observability & Cleanup** (`.env.example` reconciliation, `DATA_MODEL.md`/`AGENTS.md` count sync, `GITHUB_APP_ID` startup validation `BE-INFO-06`).

---

## 11. Phase 03 — Migration Compatibility Matrix (`0001`–`0032`)

**Post-Phase 03 Live DB State (`hopper_db`):** 40 `public` tables (+ `auth.users`), **40/40 RLS enabled**, **29/40 `FORCE RLS`**, **140 indexes** (7 added, 2 duplicates dropped in `0032`), **69 RLS policies** (+2 in `0032`), **0 migration-tracking tables** (`TD-04`), PostgreSQL **16.16** + `pgvector` **1.0.0**.

| # | Migration | Primary Schema Changes / Tables & Indexes | Security / Privilege Notes | Compat / Irreversible / Clean-DB Behavior |
|---|---|---|---|---|
| `0001` | `initial_schema.sql` | Extensions `uuid-ossp`, `vector`; enum `plan_tier`; tables `organizations`, `repositories`, `failure_signatures`, `workflow_failures`, `diagnostic_reports` + 6 indexes | Base schema; no RLS yet | Idempotent (`IF NOT EXISTS`); `idx_signatures_repo_hash` later dropped as dup in `0032` |
| `0002` | `hnsw_index.sql` | HNSW index `idx_failure_signatures_embedding_hnsw` (`m=16, ef_construction=64`, `vector_cosine_ops`) | Non-tx (`CREATE INDEX CONCURRENTLY`) | Partial failure leaves `INVALID` index (`BE-INFO-15`); verified `indisvalid=t` |
| `0003` | `gap_reconciliation.sql` | No-op placeholder | None | Idempotent |
| `0004` | `workspace_tables.sql` | Stub `auth.users`; `user_profiles`, `workspaces`, `workspace_members`, `workspace_invitations` (unused); `repositories.workspace_id`; RLS enabled on 4 tables | Default-deny until `0005` | Idempotent; `workspace_invitations` has 0 app refs |
| `0005` | `rls_policies.sql` | Stub `auth.uid()`; RLS enabled on 5 core tables + initial policies | Recursive policies + `auth.uid() IS NULL` replaced in `0006` | Idempotent |
| `0006` | `fix_rls_security_definer.sql` | 4 `SECURITY DEFINER` helpers (`get_user_workspace_ids`, `is_workspace_*`) w/ `SET search_path = public, auth`; non-recursive policies | Granted `EXECUTE` to `PUBLIC` (**fixed in `0032` / `BE-017`**) | Idempotent |
| `0007` | `link_workspace_organizations.sql` | `organizations.workspace_id` + 2 indexes + `inherit_repository_workspace_id()` trigger + backfill | Trigger fires `BEFORE INSERT OR UPDATE OF org_id` only | Idempotent |
| `0008` | `dedicated_runtime_role_and_rls_hardening.sql` | Role `hopper_app`; `FORCE RLS` on 9 tables; write/delete policies; `GRANT ALL ... TO hopper_app` | **Sets committed literal password on every re-run** until `0022` clears (`BE-019`) | Idempotent; `organizations` left `SELECT`-only (`BE-018`) |
| `0009` | `ai_budget_controller_ledger.sql` | `ai_budget_ledgers`, `ai_cost_reservations` + 3 indexes + seed row + `FORCE RLS` | `USING (TRUE)` replaced in `0012` | Idempotent; no global active unique index until `0030` |
| `0010` | `durable_queue_and_coordination.sql` | 6 queue/coord tables + 9 PL/pgSQL functions | Functions had `PUBLIC:EXECUTE` (**fixed in `0032` / `BE-017`**) | Idempotent; RLS enabled in `0016` |
| `0011` | `denormalize_workspace_id_and_leaf_rls.sql` | `workspace_id` on 3 leaf tables + 3 indexes + 3 `BEFORE INSERT` triggers + single-hop RLS; `hopper_diagnosis_locks.diagnostic_report_id` + 2 fns | Triggers do not propagate parent `UPDATE` | Idempotent |
| `0012` | `organization_ai_budget_ledgers.sql` | `organization_ai_budget_settings`, `organization_id` on budget tables, `chk_ai_budget_bounds_v2`, 4 indexes, tenant RLS | Asymmetric `ai_cost_reservations_modify` (`BE-INFO-16`) | Drops `chk_ai_budget_bounds` (forward-only) |
| `0013` | `github_integration_and_rate_limiting.sql` | `github_api_rate_limits`, `github_integration_audit_events`, `github_publication_attempts`, org/repo metadata cols + 7 indexes + RLS | RLS enabled (not `FORCE`) | Idempotent |
| `0014` | `ai_gateway_and_circuit_breakers.sql` | `ai_gateway_requests`, `ai_circuit_breakers` + 4 indexes + `SELECT`-only RLS | Blocked `hopper_app` writes (**fixed in `0032` / `BE-018`**) | Idempotent |
| `0015` | `onboarding_guidance_state.sql` | `user_onboarding_states` + 3 indexes + `get_user_profile_id()` + `FORCE RLS` | `PUBLIC:EXECUTE` (**fixed in `0032`**); requires `auth.uid()` (`BE-018`) | Idempotent |
| `0016` | `close_anonymous_access_and_cover_infrastructure_tables.sql` | Revoked table/seq/fn grants from `anon`/`authenticated`; RLS + `TO hopper_app` policies on 6 queue tables | Did **not** revoke `PUBLIC` (`BE-017`) | Idempotent; requires `anon`/`authenticated` check guarded |
| `0017` | `audit_logs_and_telemetry.sql` | `workspace_audit_logs`, `system_telemetry_events` + 5 indexes + `FORCE RLS` + `hopper_prune_operational_records()` | `SECURITY DEFINER` pruner kept `PUBLIC:EXECUTE` (**fixed in `0032` / `BE-017`**) | Idempotent |
| `0018` | `revoked_sessions_and_security_hardening.sql` | `hopper_revoked_tokens` + index + `FORCE RLS` + extended pruner | Preserved `PUBLIC:EXECUTE` on pruner (**fixed in `0032`**) | Idempotent |
| `0019` | `feedback_and_security_disclosures.sql` | `is_feedback_admin`/`is_security_reviewer` flags; 10 feedback/security/notification tables + 14 indexes + `FORCE RLS` + `TO hopper_app` | Strong separation; `FOR ALL TO hopper_app` relies on Express guards | Idempotent |
| `0020` | `auth_identity_linking.sql` | `email`/`email_verified`/`github_user_id`/`auth_provider` on `user_profiles`; `user_auth_identities` + `FORCE RLS` | Safe identity-link schema | Idempotent |
| `0021` | `extended_operational_retention.sql` | 3 indexes + `hopper_prune_extended_records()` (`SECURITY DEFINER`, `SET search_path = public`) | Properly revoked `PUBLIC`! `idx_hopper_job_dead_letters_created_at` dup dropped in `0032` | Idempotent |
| `0022` | `runtime_role_credential_hardening.sql` | Clears `hopper_app` password, re-asserts least-priv attrs, adds `hopper_set_runtime_role_password()` (`search_path=''`) | Unguarded `REVOKE ... FROM anon, authenticated, hopper_app` **fails on vanilla PG16** (`BE-019`) | Idempotent once Supabase roles exist |
| `0023` | `operational_alert_state.sql` | `hopper_alert_state` + index + `FORCE RLS` + `TO hopper_app` | Clean | Idempotent |
| `0024` | `workspace_sync_states.sql` | `workspace_sync_states` + index + `FORCE RLS` + tenant & `TO hopper_app` policies | Clean | Idempotent |
| `0025` | `sync_credential_lifecycle.sql` | 5 lifecycle cols + updated status `CHECK` (`reauth_required`) | Clean | Idempotent |
| `0026` | `remove_payment_columns.sql` | Drops `stripe_customer_id`, `stripe_subscription_id` from `organizations` | **Irreversible destructive drop** (intentional free-product cleanup) | Idempotent (`DROP COLUMN IF EXISTS`) |
| `0027` | `webhook_delivery_state_machine.sql` | 6 cols + `CHECK` + index + 3 webhook functions | `DROP FUNCTION` + `CREATE` after `0016` reset ACL to `PUBLIC` (**fixed in `0032` / `BE-017`**) | Idempotent |
| `0028` | `drop_commercial_quota_columns.sql` | Drops `monthly_run_limit`, `runs_used_this_period`, `billing_period_reset_at` | **Irreversible destructive drop** (intentional free-product cleanup) | Idempotent (`DROP COLUMN IF EXISTS`) |
| `0029` | `queue_lease_and_webhook_budget_hardening.sql` | Hardens `hopper_reap_expired_job_locks` (DLQ write) & `hopper_begin_webhook_delivery` (budget cap) | `DROP FUNCTION` reset ACL to `PUBLIC` (**fixed in `0032` / `BE-017`**); narrow WHERE race (`BE-INFO-14`) | Idempotent |
| `0030` | `global_budget_ledger_unique.sql` | 2 partial unique indexes preventing duplicate active ledgers | Clean | Idempotent |
| `0031` | `add_age_attestation.sql` | `user_profiles.age_attested_at TIMESTAMPTZ NULL` | COPPA nullable attestation | Idempotent |
| `0032` | `database_hardening_and_indexes.sql` | Revokes `PUBLIC`/`anon`/`authenticated` `EXECUTE` + locks default fn privs; adds `ai_gateway_requests`/`ai_circuit_breakers` runtime policies; adds 7 hot indexes; drops 2 dup indexes | Closes **BE-017**, **BE-021**, partial **BE-018** | Forward-only, idempotent (verified 2× on `hopper_db`) |
| `0033` | `tenant_rls_hardening.sql` | Tightens `repositories` `INSERT`/`UPDATE` RLS (`NULL` `workspace_id` requires parent org membership); adds `trg_protect_user_profile_privileges` blocking privilege flag self-escalation under tenant claim | Closes **BE-023**; preserves **BE-017** (`PUBLIC` revoked on new trigger fn) | Forward-only, idempotent (verified 2× on `hopper_db`) |

---

## 12. Phase 05 — Authorization Matrix & 2-Tenant `hopper_app` Probe Summary

### API Role & Scope Matrix

| Endpoint / Surface | Viewer / Member | Developer | Admin | Owner | Non-Member | Platform Flag Required |
|---|---|---|---|---|---|---|
| `GET /api/workspaces/:id` (`private`) | Read | Read | Read | Read | **403** | — |
| `PATCH /api/workspaces/:id` | **403** | **403** | Update | Update | **403** | — |
| `DELETE /api/workspaces/:id` | **403** | **403** | **403** | Delete | **403** | — |
| `POST /api/workspaces/:id/members` | **403** | **403** | Non-owner only (locked, **BE-024**) | Any role (last-owner guarded) | **403** | — |
| `PATCH /api/workspaces/:id/members/:userId` | **403** | **403** | Non-owner only (locked, **BE-024**) | Any role (last-owner guarded) | **403** | — |
| `DELETE /api/workspaces/:id/members/:userId` | Self leave only | Self leave only | Non-owner or self (locked, **BE-024**) | Any (last-owner guarded) | **403** | — |
| `POST /api/workspaces/:id/organizations/link` | **403** | **403** | Admin/Owner on **both** workspaces | Owner/Admin on **both** | **403** | — |
| `POST /api/repositories/:repoId/link-workspace` | **403** | **403** | Admin/Owner on **both** (CAS, **BE-025**) | Owner/Admin on **both** | **403** | — |
| `GET /api/telemetry/overview` | Read (`org_login` scoped, **BE-027**) | Read | Read | Read | **403** (if private) | — |
| `GET /api/telemetry/audit-logs` | **403** | **403** | Read | Read | **403** | — |
| `POST /api/auth/sync` | **403** | Own staged cred (`409` cross-user) | Own staged cred | Own staged cred | **403** | — |
| `GET/POST/PATCH /api/admin/feedback*` | **403** | **403** | **403** | **403** | **403** | `is_feedback_admin` / immutable ID allowlist |
| `GET/POST/PATCH /api/admin/security-reports*` | **403** | **403** | **403** | **403** | **403** | `is_security_reviewer` / immutable ID allowlist |

### Live 2-Tenant DB Probe Summary (Restricted `hopper_app` Role, `request.jwt.claim.sub = Tenant A`)
- **Cross-tenant `SELECT` (`B` as `A`):** `workspaces=0`, `organizations=0`, `repositories=0`, `failure_signatures=0`, `workflow_failures=0`, `diagnostic_reports=0`, `user_profiles=0`, `workspace_members=0`, `user_onboarding_states=0`.
- **Own-tenant sanity `SELECT` (`A` as `A`):** `repositories=1`.
- **Cross-tenant `UPDATE`/`DELETE`/`INSERT` (`B` as `A`):** `workspaces UPDATE=0`, `repositories DELETE=0`, `workflow_failures DELETE=0`, `workspace_members INSERT owner=BLOCKED`, `repositories INSERT under B=BLOCKED`.
- **Previously exploitable, now BLOCKED by `0033` (`BE-023`):** `INSERT repositories (org_B, NULL)` → **BLOCKED (RLS)**; `UPDATE user_profiles SET role='owner', is_feedback_admin=true, is_security_reviewer=true` → **BLOCKED (`42501`)**.
- **Known architectural caveat (`BE-018`):** Tables carrying `FOR ALL TO hopper_app USING (true)` (`workspace_audit_logs`, `system_telemetry_events`, `workspace_sync_states`, `feedback_*`, `security_reports*`, `hopper_notifications`, `user_auth_identities`) remain readable/writable across tenants at the SQL layer even when `request.jwt.claim.sub` is set — Express enforces tenant isolation until `withTenantContext` replaces those permissive runtime policies.
- **Pooled-connection tenant context leakage:** Verified `set_config(..., true)` clears both `request.jwt.claim.sub` and `app.current_workspace_id` cleanly on `COMMIT` and `ROLLBACK`.

---

## 13. Phase 06 — Complete Backend Endpoint Matrix

`METHOD | PATH | MIDDLEWARE | SERVICE | REPOSITORY | TABLES | TESTS`

| METHOD | PATH | MIDDLEWARE | SERVICE | REPOSITORY | TABLES | TESTS |
|---|---|---|---|---|---|---|
| `GET` | `/api/health` | Public | `checkDatabaseHealth`, `checkCoordinationHealth`, `checkQueueHealth` | Direct `db` | `pg_extension`, `hopper_job_queue`, `hopper_job_dead_letters` | `health-api.test.ts` |
| `GET` | `/api/auth/github` | `enforceAuthRateLimit(30/m)` | `user-auth` | — | `hopper_rate_limits` | `auth-gaps.test.ts` |
| `GET` | `/api/auth/github/callback` | `enforceAuthRateLimit(30/m)`, state cookie + HMAC + replay | `user-auth`, `ensureActiveWorkspace`, `stageAndEnqueueGitHubSync` | `UserProfile`, `Workspace`, `WorkspaceSync` | `user_profiles`, `workspaces`, `workspace_members`, `workspace_sync_states`, `hopper_webhook_deliveries`, `hopper_job_queue` | `auth-gaps.test.ts`, `backend-deep-audit.test.ts` |
| `POST` | `/api/auth/github/token` | `enforceAuthRateLimit(20/m)`, prod `INTERNAL_SERVICE_KEY` (deprecated public) | `user-auth`, `ensureActiveWorkspace` | `UserProfile`, `Workspace`, `WorkspaceSync` | `user_profiles`, `workspaces`, `workspace_sync_states`, `hopper_job_queue` | `backend-deep-audit.test.ts` |
| `POST` | `/api/auth/logout` | `enforceAuthRateLimit(30/m)` (**BE-029**) | `session-revocation` | Direct `db` | `hopper_revoked_tokens` | `owasp-asvs-security.test.ts`, `backend-deep-audit.test.ts` |
| `POST` | `/api/auth/dev-login` | Non-prod / non-Vercel only, `enforceAuthRateLimit(20/m)` | `user-auth`, `GitHubSyncService` | `UserProfile`, `Workspace`, `Org`, `Repo` | `user_profiles`, `workspaces`, `organizations`, `repositories` | `auth-gaps.test.ts` |
| `POST` | `/api/auth/age-attestation` | `requireAuth` | Zod literal `true` | `UserProfile` | `user_profiles` | `auth-gaps.test.ts` |
| `GET` | `/api/auth/session` | `optionalAuth` | `buildSessionPayload` | `UserProfile`, `Workspace` | `user_profiles`, `workspaces`, `workspace_members` | `auth-gaps.test.ts` |
| `GET` | `/api/auth/me` | `requireAuth` | `buildSessionPayload` | `UserProfile`, `Workspace` | `user_profiles`, `workspaces`, `workspace_members` | `auth-gaps.test.ts` |
| `POST` | `/api/auth/supabase/sync` | `requireAuth(autoProvision:false)`, RL (30/m) | `ensureActiveWorkspace` (retained, no FE caller) | `UserProfile`, `Workspace` | `user_profiles`, `user_auth_identities`, `workspaces`, `workspace_members` | `supabase-github-oauth.test.ts` |
| `GET` | `/api/auth/sync-status` | `requireAuth`, `canAccessWorkspace` | `ensureActiveWorkspace` | `WorkspaceSync`, `Workspace`, `UserProfile` | `workspace_sync_states`, `workspaces` | `github-sync-lifecycle.test.ts` |
| `POST` | `/api/auth/sync` | `requireAuth`, RL (15/m), non-viewer member, cred owner | `stageAndEnqueueGitHubSync` | `WorkspaceSync`, `Workspace`, `UserProfile` | `workspace_sync_states`, `hopper_job_queue` | `github-sync-lifecycle.test.ts`, `backend-deep-audit.test.ts` |
| `POST` | `/api/webhooks/github` | HMAC-SHA256 rawBody, delivery SM, tenant RL (120/m) | `GitHubSyncService`, `ci-queue` | `Org`, `Repo` | `hopper_webhook_deliveries`, `hopper_rate_limits`, `organizations`, `repositories`, `hopper_job_queue` | `webhook-lifecycle.test.ts`, `backend-deep-audit.test.ts` |
| `ALL` | `/api/cron/queue-drain` | `Bearer CRON_SECRET` (`timingSafeEqual`) | `drainQueue`, pruners, `dispatchOperationalAlerts` | `PostgresJobStore` | `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_alert_state`, `system_telemetry_events`, `hopper_revoked_tokens` | `cron-auth.test.ts` |
| `ALL` | `/api/cron/alert-dispatch` | `Bearer CRON_SECRET` (`timingSafeEqual`) | `dispatchOperationalAlerts` | Direct `db` | `hopper_alert_state` | `alert-dispatch.test.ts` |
| `GET` | `/api/metrics` | `Bearer METRICS_TOKEN \|\| CRON_SECRET` | `buildMetricsSnapshot`, `getAlertDeliveryHealth` | Direct `db` | `hopper_job_queue`, `ai_gateway_requests`, `ai_circuit_breakers`, `ai_budget_ledgers`, `hopper_alert_state` | `metrics-api.test.ts` |
| `GET` | `/api/user/profile` | `requireAuth` | `ensureActiveWorkspace` | `UserProfile`, `Workspace` | `user_profiles`, `workspaces`, `workspace_members` | `full-stack-integration.test.ts` |
| `PUT` | `/api/user/profile` | `requireAuth`, Zod allowlist | `ensureActiveWorkspace`, `recordWorkspaceAudit` | `UserProfile`, `Workspace` | `user_profiles`, `workspace_audit_logs` | `security-tenant-isolation.test.ts` |
| `PATCH` | `/api/user/profile/workspace` | `requireAuth`, verified membership | `recordTelemetryEvent` | `UserProfile`, `Workspace` | `user_profiles`, `workspaces`, `workspace_members`, `system_telemetry_events` | `security-tenant-isolation.test.ts` |
| `GET` | `/api/workspaces` | `requireAuth` | — | `Workspace`, `UserProfile` | `workspaces`, `workspace_members` | `workspace-owner-invariant.test.ts` |
| `POST` | `/api/workspaces` | `requireAuth`, Zod `.strict()` | `recordWorkspaceAudit` | `Workspace`, `UserProfile` | `workspaces`, `workspace_members`, `user_profiles`, `workspace_audit_logs` | `workspace-owner-invariant.test.ts` |
| `GET` | `/api/workspaces/:id` | `requireAuth`, UUID, private member check | — | `Workspace` | `workspaces`, `workspace_members` | `security-tenant-isolation.test.ts` |
| `PATCH` | `/api/workspaces/:id` | `requireAuth`, `requireWorkspaceRole(owner,admin)` | `recordWorkspaceAudit` | `Workspace` | `workspaces`, `workspace_audit_logs` | `security-tenant-isolation.test.ts` |
| `DELETE` | `/api/workspaces/:id` | `requireAuth`, `requireWorkspaceRole(owner)` | — | `Workspace` | `workspaces` | `security-tenant-isolation.test.ts` |
| `GET` | `/api/workspaces/:id/members` | `requireAuth`, `requireWorkspaceRole(all 5 roles)` | — | `Workspace` | `workspace_members`, `user_profiles` | `workspace-owner-invariant.test.ts` |
| `POST` | `/api/workspaces/:id/members` | `requireAuth`, `requireWorkspaceRole(owner,admin)`, advisory lock | `addMemberGuarded` (**BE-024**) | `Workspace`, `UserProfile` | `workspace_members`, `workspaces`, `workspace_audit_logs` | `workspace-owner-invariant.test.ts`, `backend-deep-audit.test.ts` |
| `PATCH` | `/api/workspaces/:id/members/:userId` | `requireAuth`, `requireWorkspaceRole(owner,admin)`, advisory lock | `updateMemberRoleGuarded` (**BE-024**) | `Workspace` | `workspace_members`, `workspaces`, `workspace_audit_logs` | `workspace-owner-invariant.test.ts`, `backend-deep-audit.test.ts` |
| `DELETE` | `/api/workspaces/:id/members/:userId` | `requireAuth`, self or owner/admin, advisory lock | `removeMemberGuarded` (**BE-024**) | `Workspace` | `workspace_members`, `workspaces`, `workspace_audit_logs` | `workspace-owner-invariant.test.ts`, `backend-deep-audit.test.ts` |
| `GET` | `/api/workspaces/:id/organizations` | `requireAuth`, UUID, member or public | — | `Workspace`, `Org` | `workspaces`, `organizations` | `workspace-org-bridge.test.ts` |
| `POST` | `/api/workspaces/:id/organizations/link` | `requireAuth`, `requireWorkspaceRole(owner,admin)` + source admin | `linkWorkspace` CAS + leaf propagation (**BE-025**) | `Workspace`, `Org` | `organizations`, `repositories`, `failure_signatures`, `workflow_failures`, `diagnostic_reports`, `workspace_audit_logs` | `workspace-org-bridge.test.ts` |
| `GET` | `/api/workspaces/:id/repositories` | `requireAuth`, UUID, member or public | — | `Workspace`, `Repo` | `workspaces`, `repositories` | `workspace-org-bridge.test.ts` |
| `GET` | `/api/organizations` | `requireAuth`, `canAccessWorkspace` | `sanitizeOrganizationForClient` | `Org`, `Workspace` | `organizations`, `workspaces`, `workspace_members` | `security-tenant-isolation.test.ts` |
| `GET` | `/api/repositories` | `requireAuth`, workspace/org access | — | `Repo`, `Org`, `Workspace` | `repositories`, `organizations`, `workspaces` | `security-tenant-isolation.test.ts` |
| `POST` | `/api/repositories/:repoId/link-workspace` | `requireAuth`, target+source owner/admin | `linkWorkspace` CAS + leaf propagation (**BE-025**) | `Repo`, `Org`, `Workspace` | `repositories`, `failure_signatures`, `workflow_failures`, `diagnostic_reports`, `workspace_audit_logs` | `backend-deep-audit.test.ts` |
| `GET` | `/api/repositories/:repoId/failures` | `requireAuth`, `canAccessRepository` | `scrubSecrets` | `Repo`, `Org`, `Workspace`, `WorkflowFailure` | `repositories`, `workflow_failures` | `security-tenant-isolation.test.ts` |
| `GET` | `/api/dashboard/:orgSlug` | `requireAuth`, `canAccessOrganization` | — | `Org`, `Repo`, `FailureSig`, `Workspace` | `organizations`, `repositories`, `failure_signatures`, `workflow_failures` | `security-tenant-isolation.test.ts` |
| `GET` | `/api/failures/:failureId` | `requireAuth`, `canAccessRepository` | `scrubSecrets`, repo match (**BE-028**) | `WorkflowFailure`, `Repo`, `FailureSig`, `DiagnosticReport` | `workflow_failures`, `repositories`, `failure_signatures`, `diagnostic_reports` | `security-tenant-isolation.test.ts` |
| `GET` | `/api/signatures/:id` | `requireAuth`, `canAccessRepository` / hash scope | `scrubSecrets`, safe `decodeURIComponent` | `FailureSig`, `Repo`, `Org`, `Workspace` | `failure_signatures`, `workflow_failures`, `repositories`, `organizations` | `backend-deep-audit.test.ts` |
| `GET` | `/api/diagnose/history` | `requireAuth`, UUID, member or public | `scrubSecrets` | `DiagnosticReport`, `Workspace` | `diagnostic_reports`, `workflow_failures`, `repositories`, `failure_signatures` | `backend-deep-audit.test.ts` |
| `POST` | `/api/diagnose/adhoc` | `requireAuth`, RL (15/m), 500 KB cap | `normalizeFailureLog`, `synthesizeDiagnosis` | `UserProfile`, `Workspace`, `Org` | `ai_budget_ledgers`, `ai_cost_reservations`, `ai_gateway_requests`, `system_telemetry_events` | `adhoc-auth.test.ts` |
| `GET` | `/api/telemetry/overview` | `requireAuth`, `canAccessWorkspace` | `org_login` scoped joins (**BE-027**) | Direct `db`, `Workspace` | `hopper_job_queue`, `hopper_job_dead_letters`, `ai_gateway_requests`, `ai_circuit_breakers`, `repositories`, `system_telemetry_events` | `full-stack-integration.test.ts`, `backend-deep-audit.test.ts` |
| `GET` | `/api/telemetry/audit-logs` | `requireAuth`, owner/admin only, bounded `limit` | — | Direct `db`, `Workspace` | `workspace_audit_logs`, `user_profiles` | `security-tenant-isolation.test.ts` |
| `GET/PUT/POST` | `/api/onboarding`, `/reset` | `requireAuth`, strict member check | — | `Onboarding`, `Workspace`, `UserProfile` | `user_onboarding_states`, `workspaces`, `workspace_members` | `onboarding-api.test.ts` |
| `GET/POST` | `/api/feedback`, `/capabilities`, `/:id`, `/:id/messages`, `/:id/attachments*` | `requireAuth`, RL, owner/admin, 3 MB bypass, magic-byte | `attachment-validator`, `sanitizeTelemetryPayload` | `Feedback`, `Notifications`, `Workspace`, `UserProfile` | `feedback_*`, `hopper_notifications` | `feedback-and-security-disclosures.test.ts` |
| `GET/POST/PATCH` | `/api/admin/feedback`, `/analytics`, `/:id`, `/:id/assign`, `/:id/messages` | `requireAuth`, `requireFeedbackAdmin` | — | `Feedback`, `Notifications`, `UserProfile` | `feedback_*`, `hopper_notifications` | `feedback-and-security-disclosures.test.ts` |
| `GET/POST` | `/api/security-reports`, `/:id`, `/:id/messages`, `/:id/attachments*` | `requireAuth`, RL, reporter/reviewer, AES-256-GCM, 3 MB bypass | `credential-crypto`, `attachment-validator` | `SecurityReport`, `Notifications`, `UserProfile` | `security_reports*`, `feedback_audit_events`, `hopper_notifications` | `feedback-and-security-disclosures.test.ts` |
| `GET/PATCH/POST` | `/api/admin/security-reports`, `/:id`, `/:id/messages`, `/:id/attachments/:attachmentId` | `requireAuth`, `requireSecurityReviewer` | `credential-crypto`, view audit log | `SecurityReport`, `Notifications`, `UserProfile` | `security_reports*`, `feedback_audit_events`, `hopper_notifications` | `feedback-and-security-disclosures.test.ts` |
| `GET/PATCH/POST` | `/api/notifications`, `/:id/read`, `/read-all` | `requireAuth`, `userProfileId` scoped | — | `Notifications` | `hopper_notifications` | `feedback-and-security-disclosures.test.ts` |

---

## 14. Phase 07 — GitHub Integration Lifecycle, Credential Encryption/Rotation & Webhook Reliability Report

### Lifecycle & Trust Boundaries
1. **GitHub App Auth & Installation Tokens (`app-auth.ts`):** RS256 JWT (10m TTL, `-60s` clock skew) minted from `GITHUB_APP_ID` + `GITHUB_APP_PRIVATE_KEY` (prod throws if missing, **BE-034**). Installation tokens are cached per `installationId` with a 5-minute refresh buffer and in-flight promise coalescing; empty tokens or non-finite `expires_at` timestamps are rejected before caching. Synthetic tokens are strictly forbidden in production.
2. **OAuth Identity & Token Hygiene (`user-auth.ts`, `credential-crypto.ts`, `workspace-sync.repository.ts`):** `/user/emails` requires explicit `verified: true` (**BE-004**); HMAC-signed OAuth state uses non-default secret in prod; `exchangeCodeForToken` uses a 15s timeout. One-time GitHub sync tokens are encrypted at rest with AES-256-GCM (`HOPPER_ENCRYPTION_KEY`), never placed in queue payloads, preserved only for matching `user_profile_id` (**BE-002**), retained across transient/retryable failures, and cleared only on completion, explicit revocation, or terminal `401`/`403` reauth failure. All `markSyncing`/`markCompleted`/`markTerminalFailure` writes are fenced on `active_sync_request_id` (**BE-033**).
3. **API Client, Rate Limiter & Redirect Safety (`api-client.ts`, `rate-limiter.ts`):** Production enforces `https:`, rejects embedded credentials and loopback hosts (**BE-009**), strips `Authorization`/`Cookie`/`Proxy-Authorization` across origins, validates redirect targets via `assertSafeOutboundUrl`, and cancels intermediate 3xx response bodies (**BE-037**). Malformed/non-finite `x-ratelimit-*` headers are ignored (**BE-037**). `429`/secondary limits throw immediately (`isThrottled: true`) so queue leases are not held during backoff; `5xx` retries with capped exponential backoff + jitter.
4. **Webhook Ingress & Delivery State Machine (`webhooks.ts`, `queue/coordination.ts`):** Raw-body HMAC-SHA256 verified with `crypto.timingSafeEqual`. `hopper_webhook_deliveries` deduplicates `x-github-delivery` IDs with atomic lease takeover, in-flight conflict rejection, dead-lettering, and state transitions. Production rejects missing/non-positive-integer identity fields (incl. `githubJobId`) with `422` (**BE-036**).
5. **Repo/Org Sync & PR Reporting (`sync-service.ts`, `pr-reporter.ts`, `log-fetcher.ts`):** User sync checks foreign-workspace ownership (**BE-003**), re-checks actor membership in the worker (**BE-026**), and scrubs `GitHubSyncError`/`last_error` (**BE-038**). Installation webhooks validate fields, skip cross-org repos, and guard audit logging against `null` entries (**BE-036**). PR sticky comments, Check Runs, and workflow reruns validate `repoFullName`/`prNumber`/`runId`, bound comment size (`60,000` chars), escape Markdown/HTML, verify dashboard link origins (**BE-010**), and scrub secrets in `summary`, `raw_details`, and error records (**BE-035**).

### Offline Simulation Matrix vs. Unexecuted Live Checks

| Scenario | Verification Mode | Status | Evidence |
|---|---|---|---|
| Invalid HMAC signature & raw-body tampering | Offline (unit/HTTP) | **PASS** | `webhook-delivery-state.test.ts`, `webhook.test.ts` |
| Duplicate, in-flight, replay & lease-takeover webhook deliveries | Offline + local PG | **PASS** | `webhook-delivery-state.test.ts` |
| Out-of-order / superseded sync jobs (`active_sync_request_id` fencing) | Offline (unit) | **PASS** | `backend-deep-audit.test.ts` (`BE-033`) |
| Missing/non-integer production webhook identity fields (`422`) | Offline (HTTP) | **PASS** | `backend-deep-audit.test.ts` (`BE-036`) |
| Malformed/null/cross-org `installation_repositories` payloads | Offline (unit) | **PASS** | `backend-deep-audit.test.ts` (`BE-036`) |
| Missing `GITHUB_APP_ID` / empty token / invalid `expires_at` | Offline (mocked API) | **PASS** | `backend-deep-audit.test.ts` (`BE-034`) |
| GitHub `401`, `403`, `404`, `410`, `429`, `502` & `AbortError` timeout | Offline (`fetchImpl` seam) | **PASS** | `backend-deep-audit.test.ts` (`BE-037`) |
| Malformed `x-ratelimit-*` headers & 3xx redirect body cancellation | Offline (`fetchImpl` seam) | **PASS** | `backend-deep-audit.test.ts` (`BE-037`) |
| Pagination interruption (`page=1` ok → `page=2` `503`) + secret scrubbing | Offline (`fetchImpl` seam) | **PASS** | `backend-deep-audit.test.ts` (`BE-038`) |
| Failed sync credential retention (`503`) vs. clearing (`401` / completion) | Offline + local PG | **PASS** | `github-sync-lifecycle.test.ts` |
| Repeated sync idempotency & worker crash recovery | Offline + local PG | **PASS** | `github-sync-lifecycle.test.ts` |
| PR comment retry (`503` → `PATCH` existing sticky) & traversal/scrub guards | Offline (mocked API) | **PASS** | `backend-deep-audit.test.ts` (`BE-035`), `pr-reporter.test.ts` |
| Real GitHub App installation, live webhook ingress, live token minting | **Live GitHub (not executed)** | **NOT RUN** | Requires real GitHub App private key & public tunnel; intentionally excluded from offline CI |

---

## 15. Phase 08 — Durable Queue State Machine, Concurrency & Fault-Injection Report

### Delivery Semantics (No Exactly-Once Pretense)
Hopper uses **PostgreSQL 16 as the sole durable queue (`hopper_job_queue`)** with **at-least-once delivery** and **idempotent side effects** (`hopper_processed_events`, sticky PR comments, upsert repositories). Vercel Queues (`queue/v2beta`) is **not enabled** because the backend deploys as a Vercel container service (`vercel.json` uses `*/15 * * * *` `POST /api/cron/queue-drain` as the authoritative production consumer; local development uses `workers/index.ts`).

### Job & Processed-Event State Machine

```mermaid
stateDiagram-v2
    [*] --> pending : enqueue (UNIQUE queue_name, idempotency_key; max_attempts 1..20)
    pending --> processing : hopper_claim_jobs (FOR UPDATE SKIP LOCKED, attempts + 1, lease)
    failed --> processing : hopper_claim_jobs (available_at <= NOW, attempts < max_attempts)
    processing --> processing : renewLease (workerId match AND lock_expires_at > NOW)
    processing --> completed : complete (workerId fence) + completeProcessedEvent('completed')
    processing --> failed : retry (deferred lock contention; attempts - 1)
    processing --> failed : fail CTE (transient, attempts < max_attempts, exp backoff + jitter)
    processing --> dead : fail CTE (exhausted or permanent Zod/4xx) + atomic DLQ INSERT
    processing --> failed : hopper_reap_expired_job_locks (crash; deletes in_flight claim)
    processing --> dead : hopper_reap_expired_job_locks (attempts >= max_attempts) + DLQ INSERT + deletes in_flight claim
    dead --> pending : requeueDeadLetter CTE (deletes DLQ + processed claim, attempts = 0)
    completed --> [*]
```

### Fault-Injection & Concurrency Results

| Scenario | Mode | Result | Evidence |
|---|---|---|---|
| Worker killed (`SIGKILL`) mid-flight with active `in_flight` claim | Live PG (`0034`) | **PASS** — reap resets job AND deletes `in_flight` claim; Worker B retries & completes; `completed` stays deduped | `backend-deep-audit.test.ts` (`BE-039`) |
| 5 simultaneous consumers racing for 6 jobs (`FOR UPDATE SKIP LOCKED`) | Live PG | **PASS** — 6/6 claimed across 5 workers, `0` duplicates | `backend-deep-audit.test.ts` (`BE-041/Phase08`) |
| Lease expires during execution; stale worker calls `renewLease`/`complete`/`fail` | Live PG | **PASS** — `renewLease()` returns `false` (cannot self-resurrect, **BE-043**); stale `complete`/`fail` fenced out | `backend-deep-audit.test.ts` (`BE-040/042/043`), `queue-job-store-postgres.test.ts` |
| Retry exhaustion & permanent failure with secret in error message | Live PG | **PASS** — single atomic CTE marks `'dead'` + inserts 1 DLQ row; secret scrubbed in both tables (**BE-040**) | `backend-deep-audit.test.ts` (`BE-040/042/043`) |
| Dead-letter recovery (`requeueDeadLetter`) | Live PG | **PASS** — removes DLQ row, clears claim, resets job to `pending` (`attempts = 0`, `last_error = NULL`) | `backend-deep-audit.test.ts` (`BE-040/042/043`) |
| Duplicate job delivery (`enqueue` same key / `handleQueueMessage` replay) | Live PG + Memory | **PASS** — `duplicate: true` per `(queueName, idempotencyKey)` (**BE-044**) | `queue-job-store-postgres.test.ts`, `queue-consumer.test.ts`, `backend-deep-audit.test.ts` |
| Provider timeout (`TransientRetryableError` + `retryAfterSeconds`) | Memory | **PASS** — rescheduled to `failed` (not dead-lettered) | `backend-deep-audit.test.ts` (`BE-044/Phase08`) |
| Malformed payload (`ZodError`) | Memory | **PASS** — dead-lettered immediately on attempt 1 | `queue-lifecycle.test.ts`, `queue-consumer.test.ts` |
| PostgreSQL interruption during coordination lock | Mocked DB fault | **PASS** — fails closed, scrubs error text (**BE-044**) | `backend-deep-audit.test.ts` (`BE-044/Phase08`) |
| Worker restart with pending jobs | Memory + Loop | **PASS** — clean restart drains pending jobs without overlapping ticks | `backend-deep-audit.test.ts` (`BE-044/Phase08`), `worker-loop.test.ts` |
| `cron` drain contract & `vercel.json` schedule (`*/15`) | HTTP + Static | **PASS** — `CRON_SECRET` gated, UUID `workerId`, clamped batch `1..100` | `cron-api.test.ts`, `queue-production-contract.test.ts` |
| `anon` privilege probe on `hopper_complete_processed_event` | Live PG | **PASS** — `EXECUTE = false` (preserves **BE-017**) | `backend-deep-audit.test.ts` (`BE-039`), `rls-coverage.test.ts` |

---

## 16. Phase 09 — CI Log Ingestion, Parser Accuracy, Security & Performance Report

### Pipeline Flow (Bounded 300 KB Tail Design Preserved)
```text
GitHub Log Stream (HTTP 302 raw text, no ZIP decompression)
  -> streamLogWithHeadTailBuffer (64 KB head + 256 KB tail, chunked Uint8Array.set, O(1) memory)
  -> boundRawLog (600 KB cap: 150 KB head + 450 KB tail)
  -> stripAnsiAndRunnerNoise (CSI, OSC hyperlinks, NUL/C0, bidi overrides, bare \r, GH timestamps/##[group])
  -> scrubSecrets (2 MB cap, 64 KB/line cap, 16 families + env vars + truncated PEM fallback)
  -> sliceFailedStepLog (reserve final 8 lines FIRST, fill remaining up to maxLines=45 with top-3 anchors)
  -> computeFailureSignature (SHA-256 normalizing UUIDs, paths, timestamps, line:col, durations, ports)
  -> wrapUntrustedCiLog / get_log_excerpt (strips </?UNTRUSTED_CI_LOG> breakout tags before LLM prompt)
```

### Measured Performance & Accuracy Summary
- **10 MB synthetic binary/text stream (`streamLogWithHeadTailBuffer`):** **`3.06 ms`**, **`0.57 MB` heap delta**, **`327,745` output bytes** (exact 64 KB head + 256 KB tail + truncation marker; `0`-byte bounds guarded).
- **Redaction coverage:** GitHub (`ghp_`/`gho_`/`ghs_`/`ghu_`/`github_pat_`), Slack, Google, Anthropic, OpenAI, **Groq (`gsk_`)**, **NVIDIA NIM (`nvapi-`)**, **npm (`npm_`)**, AWS (`AKIA`/`ASIA` + `AWS_SECRET_ACCESS_KEY`), DB URIs, HTTP embedded creds, JWT, Bearer, Auth/API-key headers, **Cookie/Set-Cookie**, env secrets, full PEM blocks, and **truncated PEM blocks missing `END`** — zero false positives on ordinary stack traces / booleans / package names (`scrubber.test.ts`).
- **Multi-ecosystem accuracy:** Verified fixtures across **GitHub Actions** (`##[error]` + exit code `137`), **Jest/Vitest**, **Python `pytest`**, **Rust `cargo`** (`thread panicked` + `error[E\d+]`), **Go**, **Playwright** (timeout), **Docker OOM** (`137`), and **npm / `tsc`** (`ELIFECYCLE`, `error TS2322`).
- **Prompt-injection posture:** System prompt enforces data-only handling; both `prompt-builder.ts` and `tool-registry.ts` strip closing wrapper tags (`</?UNTRUSTED_CI_LOG>`, `</?untrusted_ci_log>`) and apply `scrubSecrets()` so untrusted logs cannot break out of data fences or become executable instructions.

---

## 17. Phase 10 — Fingerprint Accuracy Corpus, Heuristic Math & Vector Report

### Fingerprint Accuracy Matrix (`BE-051`)
| Test Pair | Expected | Actual | Notes |
|---|---|---|---|
| Identical failure across runs | Same SHA-256 | **MATCH** | Deterministic SHA-256 (`64` hex chars) |
| Line numbers, `/home/runner/work` vs `/github/workspace`, `/tmp/run-111` vs `/tmp/run-999`, `node_modules/.pnpm/undici@6.18.0` vs `6.21.1` | Same SHA-256 | **MATCH** | Fixed broken `\b` before `/tmp` & added Docker/`.pnpm` norm |
| `EADDRINUSE port 5432` vs `EADDRINUSE pid 5432` | Distinct SHA-256 | **DISTINCT** | Fixed `pid`→`port <NUM>` collision |
| Assertion `version 1.2.0 got 2.0.0` vs `got 3.0.0` | Distinct SHA-256 | **DISTINCT** | Assertion literals preserved |
| Randomized stack ordering (`foo -> bar` vs `bar -> foo`) | Distinct SHA-256 | **DISTINCT** | Prevents unrelated grouping |
| 5 concurrent PG `upsert()` calls on same `(repo_id, signature_hash)` | `total_occurrences = 5` | **PASS** | Atomic `ON CONFLICT DO UPDATE` |

### Additive Flakiness Heuristic Verification (`modelType: 'heuristic'`, NOT Bayesian Posterior)
| Case | Independent Formula | Computed | Classification |
|---|---|---|---|
| Sparse (`0` retries, `1` obs) | `max(2, 0)` | **`2`** | `insufficient_data` |
| `1` retry pass (`4` fresh obs) | `+55` | **`55`** | `flaky` |
| `2` retries + `4` PRs + default branch no-intersect + `2` main | `min(99, 75+25+35+10=145)` | **`99`** | `flaky` |
| PR branch code intersection (`0` retries, `4` PRs) | `min(15, 25)` | **`15`** | `deterministic` |
| `2` clean-branch oscillations (`0` retries, `4` fresh obs) | `+20` | **`20`** | `flaky` |
| Infra transient (`ETIMEDOUT`, even w/ `3` retries) | pinned `2` | **`2`** | `infra_transient` |

### Vector Similarity & Embedding Posture
- Provider embeddings (`generateEmbedding`) strictly enforce `1536` dimensions (`EMBEDDING_DIMENSION`), falling back to tagged deterministic unit vectors (`WeakSet`) that `FailureSignatureRepository` refuses to persist or compare against real pgvector HNSW embeddings.
- `findSimilarByEmbedding` clamps `threshold ∈ [0, 1]` and `limit ∈ [1, 100]`, uses `repo_id` scoping (`BE-050`), and gracefully returns `[]` when `embedding` is empty/non-finite/synthetic.
- Note (`BE-INFO-17`): `idx_failure_signatures_embedding_hnsw` is global across repos; revisit with `hnsw.iterative_scan` or over-fetching under high repo skew.

---

## 18. Phase 11 — AI Gateway Architecture, Provider Matrix & Security Report

```mermaid
flowchart LR
    Caller["DiagnosisEngine / AgentOrchestrator (6 stages, bounded)"] --> Scrub["scrubMessages + wrapUntrustedCiLog"]
    Scrub --> Router["ModelRouter (role, json_mode, tools, context, free-first)"]
    Router --> Chain["Provider Chain: groq -> nvidia-nim -> deterministic"]
    Chain --> CB["CircuitBreaker (3 fails -> open 30s -> 1 half-open probe)"]
    CB --> Quota["QuotaManager (fail-closed reservation + reconcile)"]
    Quota --> BH["Bulkhead (capped 1..100 concurrent)"]
    BH --> Retry["withRetries (capped 0..5, jitter, Retry-After, deadline 300s)"]
    Retry --> Val["Zod DiagnosisOutputSchema + OutputValidator + verifyDiagnosisGrounding"]
    Val -->|invalid / 1 repair| FB["Deterministic Fallback (isFallback=true, failureCodes)"]
    Val -->|valid| Tel["PostgresTelemetrySink (sanitized, no raw keys)"]
```

### Provider Reliability Matrix
| Provider | Auto-Failover | Models / Tier | JSON Mode | Tool Calling | Status |
|---|---|---|---|---|---|
| **Groq** (`groq.ts`) | Yes (Primary, free) | `openai/gpt-oss-120b`, `openai/gpt-oss-20b` (prod); `qwen/qwen3.8-27b`, `minimax-m2.7` (preview) | Verified (`json_mode`) | Verified on GPT-OSS | Isolated CB/bulkhead; no keys leaked |
| **NVIDIA NIM** (`nvidia-nim.ts`) | Yes (Secondary, free/eval) | `nemotron-3-super-120b`, `nemotron-3.5-lightning-30b`, `qwen3-next-80b`, `llama-3.3-70b` | `prompt_only` | `unverified` | Best-effort eval tier; isolated CB/bulkhead |
| **Anthropic** (`provider-runner.ts`) | Opt-in only (not auto-constructed in `AiGateway`) | `claude-3-5-haiku-20241022` | `prompt_only` | `unverified` | Transient body cancel added (**BE-057**) |
| **OpenAI** (`embeddings.ts` / opt-in) | Opt-in only | `gpt-4o-mini`; `text-embedding-3-small` (`1536`-dim) | `json_mode` | `unverified` | `1536`-dim enforced (**BE-053**) |
| **Deterministic Fallback** | Always reachable | `heuristic-rules-v3` (`$0`) | Exact schema | N/A | Explicit `provider='deterministic'`, `isFallback=true`, `fallbackReason`, `failureCodes` |

### AI Security Controls Verified
- **Credential protection:** `sanitizeSensitiveText()` strips env API keys + token patterns from all provider errors, circuit records, quota accounting, and telemetry; `401`/`403` fail fast without retries.
- **Prompt-injection & read-only tools:** All `ToolRegistry` tools are strictly read-only (`get_*`), reject unregistered tools (`exec_shell`), cap args at `10 KB`, enforce `5s` timeouts, validate input/output via Zod, and strip `</?untrusted_ci_log>` breakout tags (**BE-049**).
- **Evidence grounding:** `verifyDiagnosisGrounding()` rejects empty/whitespace-only and `<6`-char punctuation matches (**BE-056**), dropping unverified outputs to `low` confidence (`<= 20`).
- **Cost & resource bounds:** `AI_MAX_RETRIES` capped `0..5`, `AI_MAX_CONCURRENT_REQUESTS` `1..100`, request timeout `<= 120s`, overall deadline `<= 300s` (**BE-055**); `QuotaManager` reconciles reservations in `finally` on every exit path.
- **Zero live provider calls in CI:** All Phase 11 tests run offline with deterministic mocks (`fetchImpl`).

---

## 19. Phase 12 — Resource Governance & Operational Reliability Report

### Part A — AI Budget & Resource Governance
- **Atomic reservation & concurrency control:** `AiBudgetController.reserveBudget()` locks the active `ai_budget_ledgers` row via `FOR UPDATE`, preventing concurrent over-admission. Live PostgreSQL 6-way concurrent race (`$0.03` nominal / `$0.04` hard cap) admitted exact `2` reservations and rejected `4`.
- **Settlement integrity (`BE-060`):** `settleReservation()` clamps `promptTokens`, `completionTokens`, `cacheWriteTokens`, `cacheReadTokens` non-negative (`Number.isFinite(n) && n > 0`) and `latencyMs >= 0`; duplicate settlement is idempotent.
- **Expired reservation recovery (`BE-060`):** Previously `reconcileExpiredReservations()` had zero callers in `backend/src/`. Now wired best-effort into `POST /api/cron/queue-drain` returning `budgetReconciled`, reclaiming crashed pre-flight holds on every 15-minute cron cycle without blocking queue draining.

### Part B — Observability & Alerting
- **Protected metrics endpoint:** `GET /api/metrics` fails closed (`503` without `METRICS_TOKEN`/`CRON_SECRET`, `401` on invalid bearer). `buildMetricsSnapshot()` is the single source of truth shared with `dispatchOperationalAlerts()`.
- **Secret redaction (`BE-058`):** `database.error`, `queue.error`, and `aiGateway24h.error` now pass through `scrubSecrets(...).slice(0, 200)`.
- **Alert dispatch resilience (`BE-059`):** `COOLDOWN_MS` validated via `parseCooldownMs()` (`finite >= 0`); non-OK retry responses cancel `res.body` before retrying; `hopper_alert_state` (`0023`) enforces dedupe/cooldown/warning→critical escalation without recursive alert loops; SSRF-guarded (`assertSafeOutboundUrl`); `last_error` sanitized prior to persistence.
- **Non-blocking observability:** Telemetry, alert dispatch, and budget reconciliation run inside best-effort guards so observability failures never crash request handling or queue draining.
- **No paid monitoring dependencies:** Built entirely on PostgreSQL tables, structured JSON logs with `x-request-id`, and optional webhook delivery (`ALERT_WEBHOOK_URL` / `DISCORD_WEBHOOK_URL`).

### Part C — Operations & Runbooks
- **Disaster recovery (`docs/operations/DISASTER_RECOVERY.md`):** Local staging-grade `pg_dump -Fc` / `pg_restore` drill verified (`217 ms` dump, `555 ms` restore, all RLS/indexes/constraints intact). Production Supabase PITR remains **UNVERIFIED / BLOCKED** on operator credentials.
- **Retention & cleanup:** Bounded 90-day pruning via `hopper_prune_operational_records` and `hopper_prune_extended_records` invoked in `POST /api/cron/queue-drain` (24h queue coordination pruning also wired).
- **Credential rotation (`docs/security/CREDENTIAL_ROTATION_RUNBOOK.md`):** `SEC-003` code guard blocks retired `0008` baseline password in production; Staging/Production operator execution of `backend/scripts/rotate-runtime-role.mjs` remains an open gate.
- **Runbook drift noted:** `docs/operations/OPERATIONAL_RUNBOOK.md` still references migration range `0001`–`0021` and `54 files / 385 tests` (current branch: `0001`–`0034`, `68 files / 530 tests`). Also note `ALERT_WEBHOOK_URL`/`DISCORD_WEBHOOK_URL` is not configured in local env; production channel verification is a staging gate.

---

## 20. Phase 04 — Authentication & Session Lifecycle Diagram (Standalone Audit)

```mermaid
sequenceDiagram
    participant B as Browser
    participant API as Express /api/auth
    participant GH as GitHub OAuth
    participant DB as PostgreSQL
    B->>API: GET /api/auth/github?ageVerified=true
    API-->>B: 302 GitHub + HttpOnly SameSite=Lax hopper_oauth_state (HMAC + a1 flag)
    B->>GH: Authorize (read:user, user:email)
    GH-->>B: 302 /api/auth/github/callback?code=...&state=...
    B->>API: Callback + hopper_oauth_state cookie
    API->>API: Narrow query (BE-063) + constantTimeEqual + HMAC/expiry + single-use claim
    API->>GH: exchangeCodeForToken (scrubbed error, non-empty token BE-062)
    API->>GH: fetchGitHubUser + /user/emails (verified=true only)
    API->>DB: Upsert user_profiles + ensureActiveWorkspace
    API->>API: createSessionToken (rejects DEFAULT_DEV_JWT_SECRET in prod BE-061)
    API-->>B: 302 /app/overview + HttpOnly Secure SameSite=Lax hopper_session
    B->>API: POST /api/auth/logout
    API->>API: enforceAuthRateLimit (preserves 429 w/o clearing cookie BE-064)
    API->>DB: INSERT hopper_revoked_tokens (cached ONLY after DB commit BE-066)
    API-->>B: 200 + Clear hopper_session
```
