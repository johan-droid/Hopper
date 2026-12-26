# 04 — System Architecture

Hopper is architected as a **two-service web application** (Next.js 16 frontend + Express 4 container backend) backed by a single **PostgreSQL + `pgvector`** database that serves both relational state and durable background job execution.

---

## 1. Overall System Architecture (Diagram 1)

```mermaid
flowchart TB
  Dev["Developer Browser"]
  GitHub["GitHub.com (OAuth, Actions Webhooks, REST API)"]
  NextUI["Frontend Service (Next.js 16 + React 19)"]
  GatewayProxy["Vercel Multi-Service Router (vercel.json)"]
  ExpressAPI["Backend API (Express 4 Container)"]
  PG[("PostgreSQL 16/17 + pgvector (Data + Outbox + RLS)")]
  CronOrWorker["Queue Consumer (Vercel Cron every 15m or Local Worker)"]
  Engine["HopperEngine (Normalize -> Context -> Flakiness -> Diagnose -> Publish)"]
  AIGateway["AiGateway (Groq -> NVIDIA NIM -> Deterministic Fallback)"]
  SlackDiscord["Slack / Discord Alert Webhooks"]

  Dev -->|"HTTPS page loads & UI actions"| GatewayProxy
  GatewayProxy -->|"All non-/api routes"| NextUI
  GatewayProxy -->|"/api/* & /auth"| ExpressAPI
  GitHub -->|"Signed POST /api/webhooks/github"| GatewayProxy
  ExpressAPI -->|"Read/Write + Enqueue Jobs"| PG
  CronOrWorker -->|"POST /api/cron/queue-drain (CRON_SECRET)"| ExpressAPI
  CronOrWorker -->|"FOR UPDATE SKIP LOCKED claim"| PG
  CronOrWorker -->|"Dispatch process-workflow-job"| Engine
  Engine -->|"Query history & cache, save report"| PG
  Engine -->|"Diagnose scrubbed snippet"| AIGateway
  Engine -->|"Upsert sticky PR comment / check run"| GitHub
  CronOrWorker -->|"Enqueue high-flakiness alert"| SlackDiscord
```

### Why This Architecture Exists
- **Fast webhook acknowledgement:** GitHub requires webhook responses within seconds. `POST /api/webhooks/github` verifies the HMAC-SHA256 signature, records `delivery_id` for replay deduplication, enqueues a row into `hopper_job_queue`, and immediately returns HTTP `202`.
- **Serverless-safe durability:** Vercel request handlers cannot rely on in-memory background tasks surviving after a response finishes. Persisting jobs into `hopper_job_queue` guarantees work survives container restarts and drains either via local `npm run worker` or Vercel Cron (`*/15 * * * *` -> `/api/cron/queue-drain`).
- **Least-privilege DB roles:** Production runtime queries use `DATABASE_URL` (`hopper_app` restricted role subject to RLS policies), while schema migrations and role rotation run explicitly with `DIRECT_URL`.

---

## 2. Trust Boundaries & Security Controls

| Boundary | Enforcement Mechanism | Source Location |
|---|---|---|
| Browser <-> Backend | HttpOnly SameSite cookies (`Set-Cookie`), HMAC-signed OAuth state cookie (`__Host-` / `oauth_state`), `csrfOriginProtectionMiddleware` on state-changing routes | `backend/src/server/routes/auth.ts`, `backend/src/server/app.ts` |
| GitHub Webhook <-> Express | Raw request body preserved cleanly before JSON parsing -> `verifyGitHubWebhookSignature()` (`crypto.timingSafeEqual`) -> `claimWebhookDelivery()` | `backend/src/server/app.ts`, `backend/src/lib/github/app-auth.ts` |
| Tenant A <-> Tenant B | Route-level `canAccessWorkspace` / `requireWorkspaceRole` checks + `workspace_id` foreign keys (`0007`, `0011`) + PostgreSQL RLS (`0005`, `0033`) | `backend/src/server/middleware/tenant-access.ts`, `backend/src/server/middleware/rbac.ts` |
| Untrusted CI Logs <-> LLM/DB | `normalizeFailureLog()` bounds raw input (600 KB cap), strips ANSI, scrubs secrets (`SecretScrubber`), and frames prompts defensively | `backend/src/lib/parser/ci-log-pipeline.ts`, `backend/src/lib/ai/diagnosis/prompt-builder.ts` |
| GitHub Tokens at Rest | AES-GCM encrypted server-side via `HOPPER_ENCRYPTION_KEY` in `workspace_sync_states`; never passed through queue payloads or returned to browser | `backend/src/lib/security/credential-crypto.ts`, `backend/src/workers/processors/github-sync.processor.ts` |

---

## 3. Deployment Architecture (Diagram 2)

```mermaid
flowchart LR
  subgraph GitMain["GitHub main Branch (Restricted via vercel.json & ci.yml)"]
    Push["Push to main"]
  end

  subgraph CI["GitHub Actions (Node 22)"]
    Hygiene["repo:hygiene + secret & workflow checks"]
    Tests["Vitest Backend & Frontend + Next Build"]
    Playwright["Playwright E2E (Desktop + Mobile)"]
  end

  subgraph Vercel["Vercel Platform (main-only auto-deploy)"]
    Router["Edge Router (vercel.json rewrites)"]
    FrontendSvc["Frontend Service (Next.js 16)"]
    BackendSvc["Backend Service (Docker Container, Express 4)"]
    CronJob["Vercel Cron Schedule (*/15 * * * *)"]
  end

  subgraph DataAndAI["External Managed Services"]
    Supabase[("Supabase PostgreSQL 17 + pgvector")]
    GitHubApp["GitHub App API (hopper-ci-engine)"]
    Providers["Groq API / NVIDIA NIM API"]
  end

  Push --> CI
  Push --> Vercel
  Router -->|"/api/* & /auth"| BackendSvc
  Router -->|"/*"| FrontendSvc
  CronJob -->|"POST /api/cron/queue-drain (Bearer CRON_SECRET)"| BackendSvc
  BackendSvc <-->|"Pooled TLS SQL (hopper_app)"| Supabase
  BackendSvc <-->|"App JWT + Installation Token"| GitHubApp
  BackendSvc -->|"Bounded Scrubbed Diagnosis"| Providers
```

### Local Development vs. Production Parity

| Concern | Local (`npm run dev`) | Production (`vercel.json`) |
|---|---|---|
| Database | Docker PostgreSQL 16 + pgvector (`npm run infra:up`) | Supabase PostgreSQL 17 + pgvector |
| Queue Drainage | Long-lived polling process (`npm run dev:worker`) + optional inline drain | Vercel Cron (`POST /api/cron/queue-drain` every 15 minutes) |
| Frontend <-> Backend | Next dev server (`localhost:3000` / configured origin) calling local Express API (`CORS_ALLOWED_ORIGINS`) | Single origin via `vercel.json` service rewrites (`/api/(.*)` -> `backend`) |
| AI Mode | `AI_PROVIDER=mock` / deterministic fallback when offline, or live Groq/NIM keys in `backend/.env` | `AI_PROVIDER=groq` with failover to `nvidia-nim` and deterministic fallback |
