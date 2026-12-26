# 05 — Complete Request Lifecycle

This guide traces two core end-to-end flows through Hopper line-by-line:
1. **Interactive User Request:** A developer clicks **Sync repositories** (or loads the dashboard) in the browser.
2. **Automated CI Ingestion Pipeline:** GitHub sends a `workflow_job` failure webhook to Hopper.

---

## 1. Frontend-to-Backend Interactive Request Flow (Diagram 3)

Example: Clicking **Sync now** or opening `/app/repositories`.

```mermaid
sequenceDiagram
  autonumber
  participant User as "Developer Browser"
  participant Page as "RepositoriesPage / OverviewPage"
  participant Hook as "useSyncGitHubMutation (hooks.ts)"
  participant Client as "api.syncGitHub (client.ts)"
  participant Proxy as "Vercel Rewrite (/api/*)"
  participant Express as "Express Middleware Stack (app.ts)"
  participant Route as "POST /api/auth/sync (auth.ts)"
  participant DB as "PostgreSQL (workspace_sync_states + hopper_job_queue)"

  User->>Page: Clicks Sync button
  Page->>Hook: mutate()
  Hook->>Client: POST /api/auth/sync { workspaceId } (credentials: include)
  Client->>Proxy: HTTP POST + Cookie + x-request-id
  Proxy->>Express: Route to backend container
  Express->>Express: securityHeaders -> tracing -> cors -> express.json -> csrfOrigin -> rateLimit
  Express->>Route: requireAuth verifies JWT/Cookie & resolves userProfileId
  Route->>Route: enforceAuthRateLimit & check workspace membership (non-viewer)
  Route->>DB: Enqueue process-github-sync + update workspace_sync_states
  DB-->>Route: Accepted (sync metadata)
  Route-->>Client: 202 JSON { success: true, sync }
  Client-->>Hook: Parsed via SyncEnqueueResponseSchema
  Hook->>Hook: Invalidate queryKeys.syncStatus & workspace queries
  Hook->>Page: Poll useGitHubSyncStatusQuery (3s) -> on completed/failed -> invalidate repositories
```

### Key Middleware Checkpoints (`backend/src/server/app.ts`)
Every API request passes through this ordered middleware pipeline in `createApp()`:
1. **`trust proxy` & serverless prefix normalization:** Strips optional `/api/index` prefix if invoked through a serverless adapter.
2. **`securityHeadersMiddleware` & `tracingMiddleware`:** Sets strict HTTP security headers and initializes request trace context (`x-request-id`).
3. **`compressionMiddleware` & CORS:** Compresses responses and enforces `CORS_ALLOWED_ORIGINS` (credentials allowed only for allowlisted origins).
4. **`apiTimeoutMiddleware`:** Caps HTTP request latency to guard against hung sockets.
5. **Body parser (`express.json`):** Enforces `MAX_REQUEST_BODY` (default `1mb`) and preserves `req.rawBody` on non-attachment routes for webhook HMAC verification.
6. **`sanitizePrototypeMiddleware` & `csrfOriginProtectionMiddleware`:** Strips `__proto__` / `constructor` prototype pollution keys and validates `Origin`/`Referer` for cookie-authenticated browser mutations.
7. **Rate limiting (`rateLimitMiddleware`):** Protects `/api` mutations (180 req/60s default, bypassing signed `/api/webhooks` and secret-protected `/api/cron` + dedicated auth rate limiters).
8. **Mounted Routers -> `errorHandlerMiddleware`:** Formats all thrown `ApiError` and unexpected errors into `{ success: false, error: { code, message, details }, requestId }`, scrubbing any secret substrings before responding.

---

## 2. Automated CI Error Ingestion Lifecycle (Diagram 4)

```mermaid
flowchart TD
  WH["GitHub sends POST /api/webhooks/github (workflow_job completed/failure)"]
  Verify["Verify X-Hub-Signature-256 against GITHUB_APP_WEBHOOK_SECRET (timingSafeEqual)"]
  Dedup["Claim X-GitHub-Delivery in hopper_webhook_deliveries (skip duplicates)"]
  Rate["Check tenant rate limit in hopper_rate_limits"]
  Enqueue["enqueueWorkflowJob -> INSERT INTO hopper_job_queue (status: pending)"]
  Ack["Return HTTP 202 Accepted immediately"]
  Drain["Local Worker or Vercel Cron (POST /api/cron/queue-drain) claims row FOR UPDATE SKIP LOCKED"]
  Consume["handleQueueMessage -> claimProcessedEvent in hopper_processed_events"]
  Lock["acquireDiagnosisLock (repoId + commitSha:signatureHash) prevents matrix-burst duplicate AI calls"]
  Fetch["Fetch GitHub Actions job logs & commit diff via Installation Token"]
  Norm["NormalizationEngine: bound 600KB -> strip ANSI -> scrub secrets -> slice 300KB tail"]
  Intel["IntelligenceEngine: SHA-256 fingerprint + heuristic flakiness (2-99) + 6h cache check"]
  Diag["DiagnosisEngine: AgentOrchestrator via AiGateway (Groq / NVIDIA NIM / Fallback)"]
  Save["Persist workflow_failures + failure_signatures + diagnostic_reports in PostgreSQL"]
  Pub["IntegrationEngine: upsertPrStickyComment & check run on GitHub + Slack alert if flaky"]

  WH --> Verify --> Dedup --> Rate --> Enqueue --> Ack
  Enqueue -.->|"Asynchronous pick-up"| Drain
  Drain --> Consume --> Lock --> Fetch --> Norm --> Intel --> Diag --> Save --> Pub
```

### Matrix-Burst Protection Explained
When a GitHub Actions matrix builds 8 Node/OS combinations and all 8 fail on the same commit with the same test error simultaneously:
- Without locking, all 8 jobs would call the LLM concurrently and post duplicate work.
- `processWorkflowJob` (`backend/src/workers/processors/workflow-job.processor.ts`) acquires a distributed lease in `hopper_diagnosis_locks` keyed by `(repoId, commitSha:signatureHash)`.
- If another worker holds the lock, `handleQueueMessage` defers the job without burning an attempt or failing, and the second job later benefits from the 6-hour `failure_signatures` cache (`cached_root_cause` / `cached_next_check`).
