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
