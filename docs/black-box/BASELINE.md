# Black Box 1.0 — Phase 0 Backend Baseline

Inspected directly against repository HEAD `3c8484d` (`main`) before any Black Box 1.0 implementation changes.

Status legend:
- **Verified** — directly inspected in source code and/or exercised by passing checks.
- **Partially verified** — inspected in source code, not exercised live against external production systems.
- **Unknown** — not observable in this local environment.
- **Known defect** — confirmed bug, drift, or gap observed in source code.

---

## 1. Current Backend Architecture

| Component | Entry / Location | Status | Notes |
|---|---|---|---|
| Runtime & framework | Node.js `>=22` (local `v24.22.1`), Express `4.21.1`, TypeScript `5.6.3`, Zod `4.6.7` (`backend/package.json`) | Verified | ESM workspace (`"type": "module"`), built with `tsup` (`node20` target). |
| Express app factory | `backend/src/server/app.ts` (`createApp`) | Verified | No unconditional `process.exit()`; supports `serverless` path rewrite (`/api/index` -> `/api`). |
| Startup config validator | `backend/src/server/config.ts` (`validateRuntimeConfig`) | Verified | Fails closed in production for missing DB URL, webhook secret, encryption key, frontend URL, private key, JWT secret/public key, CORS origins, retired `SEC-003` password, and `AI_PROVIDER=mock`. |
| Central orchestration engine | `backend/src/engine/index.ts` (`HopperEngine`) | Verified | Already coordinates 8 sub-engines under `backend/src/engine/`. |
| Local queue worker | `backend/src/workers/worker-entry.ts`, `backend/src/workers/index.ts` | Verified | Polling loop over PostgreSQL `hopper_job_queue`; default concurrency `3`, `1000ms` interval. |
| Production cron drain | `vercel.json` (`*/15 * * * *` -> `POST /api/cron/queue-drain`) | Partially verified | Declared in `vercel.json`; live Vercel invocation not exercised here. |
| CLI & lifecycle runner | `backend/src/cli/hopper.ts`, `backend/src/cli/lifecycle.ts` | Verified | Bypasses `HopperEngine`; calls `lib/*` helpers directly. |

### Existing `HopperEngine` Sub-Engines

| Sub-engine | File | Role | Status |
|---|---|---|---|
| `IngestionEngine` | `backend/src/engine/ingestion/ingestion.engine.ts` | Legacy webhook verifier/normalizer | Known defect (drift vs `webhooks.ts`; unused by HTTP router; only called in `ingestion-engine.test.ts`). |
| `NormalizationEngine` | `backend/src/engine/normalization/normalization.engine.ts` | Wraps `normalizeFailureLog` | Known defect (passes hardcoded `'normalization'` job/step, computing a discarded fingerprint). |
| `ContextEngine` | `backend/src/engine/context/context.engine.ts` | Org/repo upsert & prior SHA failures | Verified |
| `DiagnosisEngine` | `backend/src/engine/diagnosis/diagnosis.engine.ts` | Wraps `synthesizeDiagnosis` & deterministic fallback | Verified |
| `IntelligenceEngine` | `backend/src/engine/intelligence/intelligence.engine.ts` | SHA-256 fingerprint, signature cache, flakiness heuristic, optional pgvector similarity | Verified |
| `WorkflowEngine` | `backend/src/engine/workflow/workflow.engine.ts` | Wraps `enqueueWorkflowJob` & diagnosis locks | Verified |
| `IntegrationEngine` | `backend/src/engine/integration/integration.engine.ts` | GitHub log/diff/workflow fetch, PR comment upsert, Check Run, rerun | Verified (with dev-mode fallback noted below). |
| `ObservabilityEngine` | `backend/src/engine/observability/observability.engine.ts` | Structured JSON logger with key-substring redaction | Known defect (does not call `scrubSecrets()` on string values). |

---

## 2. Existing Processing Pipelines

1. **Async GitHub CI pipeline (primary):**
   `POST /api/webhooks/github` (`webhooks.ts`) -> HMAC verify -> `beginWebhookDelivery` lease -> payload & active installation/repo check -> tenant rate limit -> `enqueueWorkflowJob` (`hopper_job_queue`) -> `completeWebhookDelivery` -> `scheduleImmediateDrain` / cron `/api/cron/queue-drain` / local worker -> `drainQueue` -> `handleQueueMessage` (`claimProcessedEvent`) -> `processWorkflowJob` (matrix-burst diagnosis lock + coalescing) -> `HopperEngine.processEvent` -> DB persistence + GitHub sticky PR comment + Check Run + optional rerun + optional Slack/Discord alert enqueue. **Verified.**
2. **Synchronous local debug webhook path:**
   `POST /api/webhooks/github?sync=true` (blocked when `NODE_ENV === 'production'`) -> `processWorkflowJob`. **Verified.**
3. **Ad-hoc diagnosis pipeline:**
   `POST /api/diagnose/adhoc` (`diagnose.ts`) -> `requireAuth` -> rate limit (15/min/user) -> direct calls to `normalizeFailureLog`, `calculateFlakinessScore`, `synthesizeDiagnosis` -> `recordTelemetryEvent`. Bypasses `HopperEngine`. **Verified.**
4. **CLI / SDLC lifecycle pipeline:**
   `backend/src/cli/hopper.ts`, `backend/src/cli/lifecycle.ts` -> direct calls to `lib/parser/*`, `lib/moat/*`, `lib/ai/diagnose.ts`. Bypasses `HopperEngine`. **Verified.**

---

## 3. API Route Inventory

Mounted in `backend/src/server/app.ts` (**Verified**):

| Prefix | Router file | Endpoints |
|---|---|---|
| `/api/health` | `app.ts` | `GET /api/health` (5s cache when healthy outside test) |
| `/api/auth` | `routes/auth.ts` | `GET /github`, `GET /github/callback`, `POST /github/token`, `POST /logout`, `POST /dev-login`, `POST /age-attestation`, `GET /session`, `GET /me`, `POST /supabase/sync`, `GET /sync-status`, `POST /sync` |
| `/api/cron` | `routes/cron.ts` | `ALL /queue-drain`, `ALL /alert-dispatch` (`CRON_SECRET` Bearer) |
| `/api/webhooks` | `routes/webhooks.ts` | `POST /github` (HMAC-SHA256 raw body, no user JWT) |
| `/api/diagnose` | `routes/diagnose.ts` | `GET /history`, `POST /adhoc` (`requireAuth`) |
| `/api/dashboard` | `routes/dashboard.ts` | `GET /:orgSlug` (`requireAuth`) |
| `/api/signatures` | `routes/signatures.ts` | `GET /:id` (UUID or hash, `requireAuth`) |
| `/api/repositories` | `routes/repositories.ts` | `GET /`, `POST /:repoId/link-workspace`, `GET /:repoId/failures` (`requireAuth`) |
| `/api/workspaces` | `routes/workspaces.ts` | CRUD + members + organizations + repositories + failures (13 routes, `requireAuth`) |
| `/api/user` | `routes/users.ts` | `GET /profile`, `PUT /profile`, `PATCH /profile/workspace` (`requireAuth`) |
| `/api/onboarding` | `routes/onboarding.ts` | `GET /`, `PUT /`, `POST /reset` (`requireAuth`) |
| `/api/failures` | `routes/failures.ts` | `GET /:failureId` (`requireAuth`) |
| `/api/organizations` | `routes/organizations.ts` | `GET /` (`requireAuth`) |
| `/api/telemetry` | `routes/telemetry.ts` | `GET /overview`, `GET /audit-logs` (`requireAuth`) |
| `/api/feedback` | `routes/feedback.ts` | `GET /capabilities`, `POST /`, `GET /`, `GET /:id`, `POST /:id/messages`, `POST /:id/attachments`, `GET /:id/attachments/:attachmentId` |
| `/api/security-reports` | `routes/security-reports.ts` | `POST /`, `GET /`, `GET /:id`, `POST /:id/messages`, `POST /:id/attachments`, `GET /:id/attachments/:attachmentId` |
| `/api/admin/feedback` | `routes/admin-feedback.ts` | `GET /analytics`, `GET /`, `GET /:id`, `PATCH /:id`, `POST /:id/assign`, `POST /:id/messages` |
| `/api/admin/security-reports` | `routes/admin-security-reports.ts` | `GET /`, `GET /:id`, `PATCH /:id`, `POST /:id/messages`, `GET /:id/attachments/:attachmentId` |
| `/api/notifications` | `routes/notifications.ts` | `GET /`, `PATCH /:id/read`, `POST /read-all` |
| `/api/metrics` | `routes/metrics.ts` | `GET /` |
| `/auth`, `/` | `app.ts` | OAuth redirect to `/api/auth/github/callback`; API root metadata/redirect |

---

## 4. Database & Migration Inventory

- **Engine:** PostgreSQL 16 + `pgvector` locally (Supabase PG 17.11 in production per `AGENTS.md`; live prod status **Unknown** in this local session).
- **Migrations:** 34 forward-only SQL files (`0001_initial_schema.sql` through `0034_queue_processed_events_lease_and_recovery.sql`). All 34 applied cleanly against local `hopper-postgres`. **Verified.**
- **Connection policy (`backend/src/db/client.ts`):** Runtime uses pooled `DATABASE_URL` (fails closed in prod if missing); migrations use `DIRECT_URL` (required in prod). Remote non-loopback production hosts require verified TLS. **Verified.**
- **Tables (40 tables across migrations):**
  - Core domain: `organizations`, `repositories`, `failure_signatures`, `workflow_failures`, `diagnostic_reports`.
  - Identity & tenancy: `user_profiles`, `user_auth_identities`, `workspaces`, `workspace_members`, `workspace_invitations`, `workspace_sync_states`, `user_onboarding_states`.
  - Queue & coordination: `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_webhook_deliveries`, `hopper_rate_limits`, `hopper_diagnosis_locks`, `hopper_processed_events`, `hopper_revoked_tokens`, `hopper_alert_state`.
  - AI & budget: `ai_budget_ledgers`, `ai_cost_reservations`, `organization_ai_budget_settings`, `ai_gateway_requests`, `ai_circuit_breakers`.
  - GitHub & audit: `github_api_rate_limits`, `github_integration_audit_events`, `github_publication_attempts`, `workspace_audit_logs`, `system_telemetry_events`.
  - Feedback & disclosures: `feedback_submissions`, `feedback_messages`, `feedback_attachments`, `feedback_assignments`, `feedback_status_history`, `feedback_audit_events`, `security_reports`, `security_report_messages`, `security_report_attachments`, `hopper_notifications`.
- **SQL functions:** `hopper_claim_jobs`, `hopper_reap_expired_job_locks`, `hopper_claim_webhook_delivery`, `hopper_begin_webhook_delivery`, `hopper_complete_webhook_delivery`, `hopper_fail_webhook_delivery`, `hopper_consume_rate_limit`, `hopper_acquire_diagnosis_lock`, `hopper_complete_diagnosis_lock`, `hopper_get_coalesced_diagnosis`, `hopper_release_diagnosis_lock`, `hopper_claim_processed_event`, `hopper_complete_processed_event`, `hopper_release_processed_event`, `hopper_prune_queue_coordination`, `hopper_prune_operational_records`, `hopper_prune_extended_records`, `hopper_set_runtime_role_password`, RLS helper functions, workspace denormalization triggers, privilege protection trigger. **Verified.**

---

## 5. Queue & Outbox Architecture

- **Primary store:** `PostgresJobStore` (`backend/src/queue/job-store.ts`) backed by `hopper_job_queue` + `hopper_job_dead_letters`. `InMemoryJobStore` is rejected when `NODE_ENV === 'production'`. **Verified.**
- **Message contract:** `QueueMessageSchema` (`backend/src/queue/types.ts`, `schemaVersion: 1`) supporting `process-workflow-job`, `process-slack-alert`, `process-github-sync`. **Verified.**
- **Delivery guarantees:** At-least-once via `hopper_claim_jobs` (`FOR UPDATE SKIP LOCKED`), heartbeat lease renewal (`renewLease`), worker-fenced `complete`/`fail`/`retry`, exponential backoff with bounded jitter (5s base, 900s cap, default 5 attempts), atomic DLQ insert on terminal failure, and expired lease reaping. **Verified.**
- **Business-level idempotency:** `hopper_processed_events` claimed in `handleQueueMessage()`, released on error/deferral, completed on success. **Verified.**
- **Coordination:** `PostgresCoordination` (`backend/src/queue/coordination.ts`) provides rate limiting, webhook delivery state machine, diagnosis locks with report coalescing, and processed-event claims. `InMemoryCoordination` is forbidden in production. **Verified.**
- **Inline drain:** `scheduleImmediateDrain()` triggers a single-flight best-effort background drain after webhook enqueue (disabled in `NODE_ENV=test` unless `QUEUE_AUTO_DRAIN=true`). **Verified.**

---

## 6. Security & Authentication Boundaries

- **Webhook ingress (`webhooks.ts`):** HMAC-SHA256 via `verifyGitHubWebhookSignature` (`crypto.timingSafeEqual`) over `req.rawBody` before any delivery claim or processing; rejects missing secret (`503`), missing rawBody (`400`), invalid sig (`401`), invalid delivery header (`400`); fails closed (`503`) if dedup or rate limit DB unavailable. **Verified.**
- **User auth (`middleware/auth.ts`):** HS256/RS256/ES256 JWT verification rejecting `alg: none`, enforcing UUID `sub`, checking `hopper_revoked_tokens` (fails closed `503` when DB unavailable). **Verified.**
- **Tenant isolation:** App-level fail-closed helpers in `middleware/tenant-access.ts` (`canAccessWorkspace`, `canAccessOrganization`, `canAccessRepository`). Pooled Express queries do not call `SET LOCAL` tenant context per request (`LIMIT-006` / `BE-018` partial — **Known limitation**).
- **Secret redaction:** `normalizeFailureLog` (`lib/parser/ci-log-pipeline.ts`) enforces ANSI stripping + `scrubSecrets` before slicing/fingerprinting; `errorHandlerMiddleware`, `sanitizeTelemetryPayload`, and AI gateway `scrubMessages` also redact secrets. **Verified.**
- **HTTP hardening (`app.ts`):** `securityHeadersMiddleware`, strict prod CORS allowlist, request-ID format validation, body size caps (`MAX_REQUEST_BODY`, default `1mb`), `sanitizePrototypeMiddleware`, `csrfOriginProtectionMiddleware`, shared API mutation rate limit (180/min/IP). **Verified.**

---

## 7. GitHub Integration Workflow

- **App auth (`lib/github/app-auth.ts`):** RS256 App JWT (10 min max), cached installation tokens with in-flight deduplication. **Verified.**
- **Log & context fetching (`lib/github/log-fetcher.ts`, `engine/integration/integration.engine.ts`):** Fetches job log stream, modified files, commit diff, workflow YAML, and resolves PR number from commit SHA when omitted. In non-production, `IntegrationEngine.fetchRawLog()` falls back to `SAMPLE_RAW_LOGS.jest_assertion_fail` on error; in production it throws. **Verified.**
- **PR reporting (`lib/github/pr-reporter.ts`):** Escapes untrusted markdown/HTML, allowlists run/dashboard URLs, caps comments at 60,000 chars, surfaces `grounding_verified`, upserts single sticky comment using `STICKY_COMMENT_MARKER`, records attempts in `github_publication_attempts`. **Verified.**
- **Dev-mode hazard:** When `installationToken` is missing or synthetic, `upsertPrStickyComment` returns `{ status: 'succeeded', commentId: 100000000 + prNumber }`. **Known defect** (dev/test mock behavior retained for existing tests; not reached with real prod tokens).

---

## 8. AI Diagnosis Workflow

- **Entry point:** `synthesizeDiagnosis()` (`backend/src/lib/ai/diagnose.ts`) -> `synthesizeDiagnosisInternal()` (`diagnosis/provider-runner.ts`) -> `verifyDiagnosisGrounding()` (`diagnosis/grounding-validator.ts`). **Verified.**
- **Routing:** `groq`, `nvidia-nim`, `gateway`, `auto` route through `AgentOrchestrator` + `AiGateway` (circuit breaker, bulkhead, `QuotaManager`, retry/deadline, failover, telemetry). `anthropic` and `openai` execute single-provider via `executeSingleProvider`. `mock`/`deterministic` call `synthesizeDeterministicDiagnosis`. **Verified.**
- **Fallback transparency:** Deterministic fallbacks set `provider: 'deterministic'`, `isFallback: true`, and `fallbackReason` — they do not fabricate live AI success. **Verified.**
- **Signature cache:** `IntelligenceEngine` uses `resolveDiagnosisCache` (6-hour TTL, repo-scoped `scopeKey`, pre-increment `last_seen_at`, bypassed on modified file overlap). `HopperEngine.resolveOrSynthesizeDiagnosis` never caches deterministic fallback or `insufficient_evidence` diagnoses. **Verified.**

---

## 9. Baseline Test Coverage & Verification Results

Observed on `2026-12-29` against HEAD `3c8484d`:

| Command | Result | Notes |
|---|---|---|
| `npm --prefix backend run test:smoke` | **PASSED** (`1` file, `2/2` tests, `204ms`) | Smoke log slicer + fingerprinter. |
| `npm --prefix backend run lint` | **PASSED** (`tsc --noEmit`, exit `0`) | Zero TypeScript errors. |
| `npm --prefix backend run build` | **PASSED** (`tsup`, ESM `130ms`, DTS `8.55s`) | Clean backend bundle + declarations. |
| `npm --prefix backend run test` (without PostgreSQL) | **FAILED** (`35` failed files / `34` passed; `75` failed / `349` passed / `122` skipped) | Pre-existing environment dependency: local `hopper-postgres` was stopped. |
| `npm --prefix backend run test` (with local `hopper-postgres` + 34 migrations) | **PASSED** (`69/69` files, `546/546` tests, `0` failed, `0` skipped, `35.61s`) | Full baseline suite green. |

Frontend test suite, Playwright E2E, and live production smoke were **Not run** during Phase 0 (Black Box 1.0 is strictly backend-internal; no frontend contracts change).

---

## 10. Deployment & Runtime Constraints

- **Hosting:** Vercel multi-service (`vercel.json`): `backend` (`runtime: "container"`), `frontend` (`framework: "nextjs"`). **Verified.**
- **Schedules:** `queue-drain` every 15 minutes (`*/15 * * * *`) -> `POST /api/cron/queue-drain`. **Verified.**
- **Branch policy (`AGENTS.md`):** `main`-only workflow (no preview branch builds). **Verified.**
- **Operational constraints (`AGENTS.md` / `KNOWN_ISSUES.md`):**
  - `BE-018` / `LIMIT-006`: Express does not set per-request RLS session context.
  - `SEC-003`: Retired `0008` `hopper_app` password rejected in prod startup; rotate out-of-band.
  - Production Vercel Deployment Protection & VCR image cap (not inspectable locally — **Unknown** live state).

---

## 11. Known Technical Debt & Drift Found in Source

| ID | Location | Finding | Classification |
|---|---|---|---|
| `BB-BASE-01` | `engine/ingestion/ingestion.engine.ts` vs `server/routes/webhooks.ts` | `IngestionEngine.ingestGitHubWebhook` is an older, divergent copy using legacy `claimWebhookDelivery`, rejecting `workflow_run`/`installation*`, returning `500` on missing secret, and fabricating IDs; `webhooks.ts` does not call it. | Known defect |
| `BB-BASE-02` | `workers/processors/workflow-job.processor.ts:53` & `engine/normalization/normalization.engine.ts:30` | `processWorkflowJob` computes a lock-key fingerprint from `jobData.rawLog || ''` with `(jobName, stepName)` BEFORE fetching real logs; `NormalizationEngine` calls `normalizeFailureLog(rawLog, 'normalization', 'normalization')` discarding the hash; `IntelligenceEngine` recomputes with `(${workflowName}:${jobName}, stepName)`. Double parsing when `rawLog` is present and empty-log lock collision when `rawLog` is absent. | Known defect |
| `BB-BASE-03` | `server/routes/diagnose.ts`, `cli/hopper.ts`, `cli/lifecycle.ts` | Ad-hoc diagnosis and CLI paths bypass `HopperEngine` and compose `lib/*` primitives directly. | Technical debt |
| `BB-BASE-04` | `engine/types.ts` & `workers/processors/workflow-job.processor.ts:146` | No versioned orchestration result contract distinguishing `complete` vs `partial` (fallback AI, publication warning) vs `failed`; `workflow-job.processor.ts` casts `EngineDiagnosisResult['status']` (includes `'failed'`) to `JobDiagnosticResult['status']` (does not). | Known defect |
| `BB-BASE-05` | `engine/observability/observability.engine.ts:51-62` | `sanitizeContext()` redacts keys by substring only and does not run `scrubSecrets()` over string values. | Known defect |
| `BB-BASE-06` | `lib/ai/diagnosis/provider-runner.ts:465-492` | Stale comment claims single-provider only while lines 479-492 route `groq`/`nvidia-nim`/`gateway`/`auto` through multi-provider `AiGateway`; default provider is `'groq'` in `provider-runner.ts:472` vs `'mock'` in `config.ts:123` outside production. | Known defect |
| `BB-BASE-07` | `lib/github/pr-reporter.ts:242-256` & `engine/integration/integration.engine.ts:58-64` | Non-production fallbacks silently return synthetic PR comment success (`100000000 + prNumber`) or `SAMPLE_RAW_LOGS.jest_assertion_fail`. | Documented limitation |
| `BB-BASE-08` | `failure_signatures` (`ISSUE-038`) | Aggregate counters do not store per-occurrence pass timestamps; 30-day flakiness recency relies on `workflow_failures.failed_at` only. | Documented limitation |
| `BB-BASE-09` | `lib/ai/gateway/task-registry.ts` (`LIMIT-009`) | 8 of 10 registered tasks have no runtime consumer yet (`failure.diagnose` and `ai.repair_output` are wired). | Documented limitation |

---

## 12. Phase 0 Exit Assessment

The existing backend already possesses a well-separated `HopperEngine`, durable PostgreSQL outbox, hardened webhook ingress, fail-closed auth/tenant helpers, and multi-provider AI gateway. **No rewrite is justified.**

Black Box 1.0 should be implemented as a minimal, versioned internal orchestration facade (`backend/src/black-box/`) that:
1. Reuses `HopperEngine` and existing `lib/*` modules without duplication.
2. Standardizes versioned request/response/stage/error/completion contracts (`schemaVersion: '1.0'`).
3. Incrementally routes `processWorkflowJob` and `POST /api/diagnose/adhoc` through it while preserving all external contracts.
4. Fixes `ObservabilityEngine` string-value secret scrubbing (`BB-BASE-05`).
5. Defers intrusive changes (`webhooks.ts` unification, lock-key hash redesign, CLI migration, DB schema changes) to documented future phases.
