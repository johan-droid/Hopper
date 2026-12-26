# 07 — Backend Developer Guide

The Hopper backend is a TypeScript **Express 4** API paired with a **PostgreSQL durable outbox worker**. Every route validates inputs with **Zod**, delegates database access to parameterized SQL repositories, and enforces workspace tenant isolation.

---

## 1. HTTP Server & Configuration (`backend/src/server/`)

- **Configuration Validation:** [`backend/src/server/config.ts`](../../backend/src/server/config.ts)
  - `validateRuntimeConfig()` checks `NODE_ENV`, mandatory production secrets (`DATABASE_URL`, `JWT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET`, `HOPPER_ENCRYPTION_KEY`), rejects placeholder defaults, and enforces strong DB credentials (`SEC-003`).
- **App Assembly:** [`backend/src/server/app.ts`](../../backend/src/server/app.ts)
  - `createApp()` builds the Express application, configures `trust proxy`, security headers, tracing IDs, gzip compression, CORS allowlist (`CORS_ALLOWED_ORIGINS`), JSON body parsing with `rawBody` capture (`MAX_REQUEST_BODY`), prototype pollution stripping, CSRF origin checks, mutation rate limits, `/api/health` (with 5-second healthy cache), 19 modular routers, and `errorHandlerMiddleware`.
- **Error Handling Contract:** [`backend/src/server/middleware/error-handler.ts`](../../backend/src/server/middleware/error-handler.ts)
  - Throw `ApiError.badRequest()`, `ApiError.unauthorized()`, `ApiError.forbidden()`, `ApiError.notFound()`, or `ApiError.conflict()` instead of inventing custom JSON errors.
  - All errors serialize consistently as `{ success: false, error: { code, message, details }, requestId }`, passing through `scrubSecrets()`.

---

## 2. API Router Directory (`backend/src/server/routes/`)

| Mount Prefix | Router File | Responsibility |
|---|---|---|
| `/api/auth` | `auth.ts` | GitHub OAuth start/callback, Supabase identity sync, HttpOnly cookie session (`/session`, `/me`, `/logout`), workspace GitHub sync (`/sync`, `/sync-status`) |
| `/api/webhooks` | `webhooks.ts` | GitHub App `workflow_job`, `workflow_run`, `installation`, `installation_repositories` HMAC-verified ingress |
| `/api/cron` | `cron.ts` | Secret-authenticated (`CRON_SECRET`) production queue drain, coordination/telemetry pruning, budget reconciliation, and operational alerts |
| `/api/diagnose` | `diagnose.ts` | Workspace diagnosis history (`GET /history`) and manual ad-hoc log triage (`POST /adhoc`, rate limited) |
| `/api/workspaces` | `workspaces.ts` | Workspace CRUD, member role RBAC (`owner`/`admin`/`developer`/`viewer`), org linking, workspace-scoped repos & failures |
| `/api/repositories` | `repositories.ts` | Tenant-scoped repository listing, manual workspace linking, repository failure lists |
| `/api/failures` | `failures.ts` | Detailed workflow failure records and linked diagnostic reports |
| `/api/signatures` | `signatures.ts` | Recurring failure signature leaderboard, detail view, semantic neighbors |
| `/api/dashboard` | `dashboard.ts` | Organization metrics and top-10 flaky test leaderboard |
| `/api/organizations` | `organizations.ts` | Sanitized organization installation metadata (zero webhook secrets/tokens returned) |
| `/api/user` | `users.ts` | Authenticated user profile management and active workspace switching |
| `/api/onboarding` | `onboarding.ts` | Persistent per-user guided onboarding tour step state |
| `/api/notifications` | `notifications.ts` | In-app notifications and optimistic mark-read state |
| `/api/telemetry`, `/api/metrics` | `telemetry.ts`, `metrics.ts` | Client telemetry and token/secret-protected operational SLO metrics |
| `/api/feedback`, `/api/security-reports` | `feedback.ts`, `security-reports.ts`, `admin-*.ts` | User feedback, bug attachments, private vulnerability disclosures, and admin triage |

---

## 3. PostgreSQL Durable Queue & Outbox Lifecycle (Diagram 10)

All background work uses [`backend/src/queue/job-store.ts`](../../backend/src/queue/job-store.ts) and [`backend/src/queue/consumer.ts`](../../backend/src/queue/consumer.ts) over PostgreSQL tables `hopper_job_queue` and `hopper_job_dead_letters`.

```mermaid
stateDiagram-v2
  [*] --> pending : "enqueueWorkflowJob / enqueueGitHubSyncJob / enqueueSlackAlertJob"
  pending --> processing : "SELECT ... FOR UPDATE SKIP LOCKED (set locked_by & lock_expires_at)"
  processing --> completed : "Processor succeeds & markCompleted()"
  processing --> pending : "Lock contention or lease expired (reapExpired resets stale lock)"
  processing --> failed : "TransientRetryableError (attempts < max_attempts, backoff available_at)"
  failed --> processing : "Ready after backoff window"
  processing --> dead : "PermanentJobError OR attempts >= max_attempts -> insert into hopper_job_dead_letters"
  failed --> dead : "Retry limit exhausted"
```

### Worker Entrypoints & Message Types
[`handleQueueMessage()`](../../backend/src/queue/consumer.ts) validates every payload with `QueueMessageSchema`, claims idempotency in `hopper_processed_events`, and routes 3 job types:
1. `process-workflow-job` -> [`processWorkflowJob`](../../backend/src/workers/processors/workflow-job.processor.ts) (calls `HopperEngine.processEvent()` under `acquireDiagnosisLock`).
2. `process-github-sync` -> [`processGitHubSyncJob`](../../backend/src/workers/processors/github-sync.processor.ts) (decrypts staged GitHub token from `workspace_sync_states`, syncs orgs/repos, classifies `reauth_required` vs retryable errors).
3. `process-slack-alert` -> [`processSlackAlert`](../../backend/src/workers/processors/slack-alert.processor.ts) (dispatches high-flakiness webhook notifications).

Execution modes:
- **Local:** `npm run dev:worker` (`backend/src/workers/worker-entry.ts`) polls continuously, or `--once` drains one batch.
- **Production:** Vercel Cron triggers `POST /api/cron/queue-drain` every 15 minutes (`vercel.json`), reaping expired locks, draining pending batches, pruning old coordination rows, and dispatching operational alerts.
