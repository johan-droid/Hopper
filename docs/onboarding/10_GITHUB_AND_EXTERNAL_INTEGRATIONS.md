# 10 — GitHub & External Integrations

Hopper integrates tightly with GitHub across three mechanisms: **GitHub OAuth (user login)**, **GitHub App JWTs + Installation Tokens (CI logs & PR comments)**, and **Signed GitHub Webhooks**.

---

## 1. Repository Connection & Asynchronous Sync Lifecycle (Diagram 5)

Syncing GitHub organizations and repositories never paginates synchronously inside an HTTP request—instead, it uses encrypted server-side credential staging in `workspace_sync_states` + `hopper_job_queue`.

```mermaid
sequenceDiagram
  autonumber
  participant User as "User Browser"
  participant AuthRoute as "/api/auth/github & /callback (auth.ts)"
  participant SyncState as "workspace_sync_states (encrypted_github_token)"
  participant Queue as "hopper_job_queue (process-github-sync)"
  participant SyncWorker as "processGitHubSyncJob (github-sync.processor.ts)"
  participant GitHubAPI as "GitHub REST API (paginated up to 10 pages)"

  User->>AuthRoute: Completes GitHub OAuth or clicks Sync now (POST /api/auth/sync)
  AuthRoute->>SyncState: Stage AES-GCM encrypted GitHub OAuth token
  AuthRoute->>Queue: Enqueue process-github-sync (returns 202 immediately)
  SyncWorker->>SyncState: Read & decrypt token server-side
  SyncWorker->>GitHubAPI: Fetch user organizations, installations & repos (max 1000 repos)
  alt "401 or revoked 403"
    SyncWorker->>SyncState: Set status = reauth_required & clear token
  else "Success"
    SyncWorker->>SyncState: Persist orgs/repos, set status = completed & clear staged token
  end
  User->>AuthRoute: UI polls GET /api/auth/sync-status -> refreshes repositories table
```

Key files:
- [`backend/src/server/routes/auth.ts`](../../backend/src/server/routes/auth.ts) — OAuth HMAC state cookie + replay protection (`claimWebhookDelivery`), `POST /api/auth/sync`, `GET /api/auth/sync-status`.
- [`backend/src/lib/github/sync-service.ts`](../../backend/src/lib/github/sync-service.ts) — `GitHubSyncService.syncUserGitHubResources()` handles pagination (`max 10 pages / 1000 repos`) and installation matching.
- [`backend/src/workers/processors/github-sync.processor.ts`](../../backend/src/workers/processors/github-sync.processor.ts) — Decrypts token server-side (`HOPPER_ENCRYPTION_KEY`), retains token across transient retries, and clears it immediately on completion or `reauth_required`.

---

## 2. GitHub Webhook Lifecycle (Diagram 6)

```mermaid
flowchart LR
  GH["GitHub App (hopper-ci-engine)"]
  Hook["POST /api/webhooks/github (webhooks.ts)"]
  Raw["rawBody buffer preserved in express.json verify hook"]
  Sig["verifyGitHubWebhookSignature (SHA-256 timingSafeEqual)"]
  Replay["claimWebhookDelivery (X-GitHub-Delivery in hopper_webhook_deliveries)"]
  RouteEvent{"Event Type"}
  Install["installation / installation_repositories -> handleInstallationLifecycleEvent"]
  Job["workflow_job / workflow_run -> enqueueWorkflowJob (hopper_job_queue)"]
  Publish["IntegrationEngine -> upsertPrStickyComment & createGitHubCheckRun"]

  GH -->|"Signed JSON payload"| Hook
  Hook --> Raw --> Sig --> Replay --> RouteEvent
  RouteEvent -->|"installation*"| Install
  RouteEvent -->|"workflow_*"| Job
  Job -.->|"Worker processes + diagnoses"| Publish
  Publish -->|"App RS256 JWT -> Installation Token"| GH
```

---

## 3. GitHub App Authentication & Sticky PR Reporting

- **RS256 App JWT & Installation Tokens:** [`backend/src/lib/github/app-auth.ts`](../../backend/src/lib/github/app-auth.ts) signs a 10-minute RS256 JWT with `GITHUB_APP_ID` + `GITHUB_APP_PRIVATE_KEY` (`generateAppJwt()`), then exchanges it for scoped installation access tokens cached in memory per `installationId` with in-flight deduplication.
- **Rate Limiter & Bounded Retries:** [`backend/src/lib/github/api-client.ts`](../../backend/src/lib/github/api-client.ts) and [`rate-limiter.ts`](../../backend/src/lib/github/rate-limiter.ts) prioritize critical paths and track GitHub quota headers in `github_api_rate_limits`.
- **Sticky PR Comment Updates:** [`backend/src/lib/github/pr-reporter.ts`](../../backend/src/lib/github/pr-reporter.ts) identifies Hopper's existing PR comment via `<!-- ci-failure-diagnosis-sticky-marker -->`, updates it in place (max `60,000` chars, scrubbed of secrets), and logs every attempt in `github_publication_attempts`.

---

## 4. Operational Notifications (Slack / Discord)

- High-flakiness workflow diagnoses (`flakinessScore >= threshold`) trigger `enqueueSlackAlertJob()` -> [`slack-alert.processor.ts`](../../backend/src/workers/processors/slack-alert.processor.ts).
- System-level queue/DB alerts configured via `ALERT_WEBHOOK_URL` are evaluated and dispatched during `/api/cron/queue-drain` without blocking queue drainage.
