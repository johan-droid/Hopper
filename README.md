# Hopper

**Automated CI/CD failure diagnosis engine and SDLC lifecycle runner.**

Hopper ingests failing GitHub Actions events, persists them in a durable PostgreSQL outbox, streams and sanitizes raw terminal logs, collapses recurring failures into canonical SHA-256 signatures, scores flakiness heuristically across runs, runs bounded multi-provider AI root-cause diagnosis, and updates a single sticky pull-request comment.

> Named after **Rear Admiral Grace Hopper** — compiler pioneer and finder of the first literal computer bug.

---

## 1. Project Overview

- **Current audit & release posture:** **`READY FOR STAGING` (`CONDITIONAL GO` for production — not yet verified on live production accounts).**
- **Product model:** Free to use. Billing, checkout, and subscription code paths have been removed (`backend/tests/free-product.test.ts`).
- **Architecture:** Express 4 + TypeScript API container, Next.js 16.5 App Router + React 19 frontend, PostgreSQL 16 with `pgvector` (serving as both primary database and durable outbox queue), and Vercel multi-service ingress.
- **Zero retired dependencies:** No Redis, BullMQ, Cloudflare Workers/Pages, Wrangler, or Stripe.

## 2. What Hopper Does

When a CI job fails, developers often wade through tens of megabytes of raw ANSI logs to separate real regressions from flaky tests or runner timeouts. Hopper automates triage without requiring edits to existing workflow YAML:

1. Verifies incoming GitHub webhooks (`HMAC-SHA256` over raw request bytes) and persists deduplicated jobs in PostgreSQL.
2. Streams failing job logs within bounded memory (`64 KB` head + `256 KB` tail), strips ANSI/OSC/control noise, and redacts credentials before storage or model egress.
3. Normalizes and hashes stack traces into canonical SHA-256 signatures (`pgvector`-backed for similarity lookup).
4. Computes an **additive flakiness heuristic (`2–99`)** from retries, PR spread, branch oscillation, and infrastructure-transient signals.
5. Dispatches a bounded 6-stage diagnosis pipeline over free-first AI providers (**Groq** primary, **NVIDIA NIM** secondary, optional opt-in **Anthropic**/**OpenAI**, deterministic offline fallback).
6. Posts or updates one sticky PR comment (and optional Check Run / workflow rerun) with evidence-grounded findings.

## 3. Core Features

| Capability | Status | Implementation Highlights |
|---|---|---|
| GitHub webhook ingress | Implemented | Raw-body HMAC-SHA256, `422` prod identity guard, delivery deduplication |
| Durable PostgreSQL outbox | Implemented | `FOR UPDATE SKIP LOCKED`, leased `in_flight`/`completed` claims (`0034`), atomic CTE `fail()` + DLQ |
| Bounded CI log pipeline | Implemented | Chunked ring buffer (`10 MB` in `3.06 ms`, `0.57 MB` heap delta), OSC/NUL/bidi strip, exit-summary retention |
| Secret redaction | Implemented | 16+ token families, Cookie headers, full & truncated PEM blocks |
| Failure fingerprinting | Implemented | SHA-256 normalization across runners (`/github/workspace`, `/tmp`), lines, ports vs PIDs, and `.pnpm` versions |
| Flakiness scoring | Implemented | Additive heuristic (`2–99`, `modelType: 'heuristic'`; not a calibrated Bayesian posterior) |
| Multi-provider AI gateway | Implemented | Circuit breakers, bulkheads, bounded retries (`0..5`), Zod validation, grounding verification, deterministic fallback |
| AI budget controls | Implemented | `FOR UPDATE` ledger reservations, non-negative settlement clamping, cron expiry reconciliation |
| Sticky PR comments & Check Runs | Implemented | Path-traversal guards, scrubbed annotations/errors, retry on `5xx` |
| Auth & multi-tenant RBAC | Implemented | GitHub OAuth + HttpOnly cookie sessions, durable revocation, workspace roles (`owner`, `admin`, `member`, `viewer`) |
| Web dashboard | Implemented | Next.js 16.5 App Router, TanStack Query v5, Zustand, self-hosted Inter & JetBrains Mono fonts |
| Observability & alerting | Implemented | Structured JSON logs with `x-request-id`, protected `/api/metrics`, SSRF-guarded alert dispatch with cooldown |
| Compliance controls | Implemented | 13+ age gate (`0031`), self-hosted fonts, no session-replay SDKs, no marketing email, `/dmca` route |
| Live production deployment & integrations | **Unverified** | Blocked on live Vercel/Supabase/GitHub App/AI provider credentials and operator gates (see §27) |

## 4. How Hopper Works — Complete Execution Lifecycle

```mermaid
sequenceDiagram
    participant GH as GitHub Actions
    participant API as Express API
    participant DB as PostgreSQL 16 (Outbox)
    participant W as Cron Drain / Worker
    participant AI as AI Gateway

    GH->>API: POST /api/webhooks/github (HMAC-SHA256)
    API->>DB: Verify signature, dedupe delivery & enqueue job
    API-->>GH: 202 Accepted (durable outbox commit)
    W->>DB: Claim job (FOR UPDATE SKIP LOCKED) + in_flight lease
    W->>GH: Fetch job log stream (bounded head + tail)
    W->>W: Strip ANSI/OSC/NUL + SecretScrubber + Slice (max 45 lines)
    W->>DB: Compute SHA-256 signature + upsert & flakiness score
    W->>AI: Scrubbed prompt inside untrusted_ci_log fence
    AI-->>W: Zod-validated, line-grounded diagnosis (or fallback)
    W->>DB: Persist diagnostic_report + mark completed
    W->>GH: Upsert sticky PR comment (optional Check Run)
```

Terminal failures after retry exhaustion are atomically written to `hopper_job_dead_letters` within the same PostgreSQL CTE rather than silently dropped.

## 5. System Architecture

```mermaid
flowchart TB
    User["Developer Browser"] --> Vercel["Vercel Multi-Service Ingress"]
    GH["GitHub App / Actions"] --> Vercel
    Vercel -->|"/api/* & /auth"| Backend["Backend Container (Express 4 + TS)"]
    Vercel -->|"/*"| Frontend["Frontend (Next.js 16.5 + React 19)"]
    Cron["Vercel Schedule (*/15 min)"] -->|"POST /api/cron/queue-drain"| Backend
    Backend --> PG["PostgreSQL 16 + pgvector\n(40 tables, RLS, durable outbox)"]
    Backend --> AI["AI Gateway\n(Groq -> NVIDIA NIM -> Deterministic)"]
    Backend --> GHAPI["GitHub REST API\n(Logs, PR Comments, Check Runs)"]
    Backend --> Alert["Optional Alert Webhook\n(Slack / Discord)"]
```

- **Local development** runs `npm run dev` (Express API + local polling worker + Next.js frontend) against Docker PostgreSQL 16 + `pgvector`.
- **Hosted deployment** (`vercel.json`) runs `services.backend` as a container (`backend/Dockerfile`) and triggers `POST /api/cron/queue-drain` every 15 minutes (`*/15 * * * *`) — production queue processing **does not depend on a persistent local worker**.

## 6. Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 16.5 (App Router), React 19, TypeScript, Tailwind CSS 3, TanStack Query v5, TanStack Virtual, Zustand v5, Zod v4, Lucide icons, self-hosted `Inter` & `JetBrains Mono` |
| Backend | Node.js `>= 20`, Express 4, TypeScript 5.6, `pg` 8, Zod v4, Commander, `tsup`, `tsx` |
| Database | PostgreSQL 16 + `pgvector` (Docker locally, Supabase in hosted environments) |
| Queue & Coordination | PostgreSQL durable outbox (`hopper_job_queue`, `hopper_job_dead_letters`, `hopper_processed_events`, `hopper_diagnosis_locks`) |
| AI Providers | Groq (primary free tier), NVIDIA NIM Catalog (secondary eval tier), Anthropic & OpenAI (opt-in only), deterministic heuristic fallback |
| Testing | Vitest v5 (backend + frontend), Playwright v1.65 + `@axe-core/playwright` |
| Deployment | Vercel multi-service (`services.backend` container + `services.frontend` Next.js) |

## 7. Backend Architecture

The backend separates HTTP ingress, domain engines, queue processing, and database access under `backend/src/`:

- **`server/`**: Pure Express application factory (`app.ts` — no `process.exit()` on import), TCP bootstrap with bounded timeouts and graceful `SIGTERM`/`SIGINT` drain (`index.ts`), middleware (`auth.ts`, `rbac.ts`, `tenant-access.ts`, `security.ts`, `request-hardening.ts`, `error-handler.ts`), and 19 route modules (`routes/`).
- **`engine/`**: Modular pipeline stages (`ingestion`, `normalization`, `context`, `intelligence`, `diagnosis`, `integration`, `workflow`, `tasks`, `observability`).
- **`queue/`**: `PostgresJobStore`, `InMemoryJobStore` (tests), `consumer.ts` (`drainQueue`, `handleQueueMessage`), and `coordination.ts` (rate limits, webhook/OAuth replay dedupe, diagnosis locks).
- **`workers/`**: Polling worker (`worker-entry.ts`, supporting `--once`) and processors (`github-sync.processor.ts`, `slack-alert.processor.ts`).
- **`lib/`**: Reusable subsystems (`ai/`, `github/`, `parser/`, `moat/`, `security/`, `observability/`, `telemetry/`, `workspaces/`, `feedback/`).
- **`db/`**: Connection pooling & strict TLS (`client.ts`), advisory-locked forward-only migrator (`migrator.ts`), and parameterized repositories (`repositories/`).
- **`cli/`**: `hopper` CLI (`lifecycle`, `doctor`, `migrate`, `simulate`, `serve`).

## 8. AI Diagnosis Engine

- **Provider routing (`backend/src/lib/ai/gateway/`):** Free-first failover chain (`groq` → `nvidia-nim` → deterministic fallback). Paid providers (`anthropic`, `openai`) are never automatic fallbacks unless explicitly enabled (`AI_ENABLE_PAID_FALLBACK=true`).
- **Resilience & cost bounds:** Isolated per-provider circuit breakers and bulkheads, capped retries (`AI_MAX_RETRIES` `0..5`), concurrency (`AI_MAX_CONCURRENT_REQUESTS` `1..100`), request timeout (`<= 120s`), and overall deadline (`<= 300s`). Transient `429`/`503`/`504` response bodies are cancelled before retry.
- **Validation & grounding:** Responses are validated against Zod `DiagnosisOutputSchema`. `verifyDiagnosisGrounding()` rejects empty/whitespace-only citations and short (`< 6`-char) reverse-substring punctuation matches, lowering confidence when unverified. Fallback results are explicitly labeled (`provider: 'deterministic'`, `isFallback: true`).
- **Read-only agent tools:** `ToolRegistry` exposes strictly read-only `get_*` tools, rejects unregistered tools, caps arguments at `10 KB`, enforces `5s` timeouts, and strips `</?untrusted_ci_log>` breakout tags.
- **Budget governance:** `AiBudgetController` locks active `ai_budget_ledgers` rows via `FOR UPDATE`, clamps token/latency counts non-negative in `settleReservation()` (preventing negative spend credits), makes duplicate settlement idempotent, and reconciles expired pre-flight reservations during `/api/cron/queue-drain`.

> **Production constraint:** `NODE_ENV=production` rejects `AI_PROVIDER=mock` at startup and requires at least one valid provider API key. Deterministic fallback may still run at runtime if all configured providers fail.

## 9. CI Failure Ingestion Pipeline

1. **Streaming retrieval (`log-fetcher.ts`):** Uses a chunked `Uint8Array.set()` ring buffer preserving `64 KB` head + `256 KB` tail in bounded memory (benchmarked at **10 MB in `3.06 ms`, `0.57 MB` heap delta**).
2. **Noise removal (`ansi-stripper.ts`):** Strips CSI/ANSI escapes, OSC hyperlinks, NUL/C0 bytes, Unicode bidi overrides, bare `\r` progress overwrites, and GitHub runner timestamps/`##[group]` markers.
3. **Credential redaction (`secret-scrubber.ts`):** Redacts GitHub, Slack, Google, Anthropic, OpenAI, Groq (`gsk_`), NVIDIA NIM (`nvapi-`), npm (`npm_`), AWS keys, database URIs, HTTP embedded credentials, JWTs, Bearer headers, `Cookie`/`Set-Cookie` headers, env-var secrets, full PEM blocks, and truncated PEM blocks missing `END`.
4. **Window slicing (`log-slicer.ts`):** Reserves the final `8` exit-summary lines *before* filling remaining slots (up to `maxLines = 45`) with top error anchors. Detects `jest`/`vitest`, `pytest`, `cargo`, `playwright`, `go`, `docker`, and `npm`/`tsc` errors.
5. **Prompt fencing:** Untrusted logs are wrapped in `<untrusted_ci_log>` delimiters after stripping closing wrapper tags to reduce prompt-injection risk.

## 10. Failure Fingerprinting and Flakiness Detection

- **Fingerprinting (`fingerprinter.ts`):** Normalizes volatile tokens (UUIDs, timestamps, memory addresses, line:column numbers, durations, `/tmp` & `/var/folders`, `/github/workspace`, `node_modules/.pnpm/<pkg>@<ver>`, ports vs PIDs kept distinct) before hashing with SHA-256. Assertion literals and stack frame ordering are preserved to prevent false grouping.
- **Vector similarity (`embeddings.ts`, `failure-signature.repository.ts`):** Provider embeddings enforce exact `1536`-dim OpenAI vectors (`EMBEDDING_DIMENSION`); synthetic offline fallback vectors are tagged and never persisted into `pgvector` HNSW indexes. Queries clamp `threshold ∈ [0, 1]` and `limit ∈ [1, 100]` and scope by `repo_id`.
- **Flakiness scoring (`flakiness-engine.ts`):** Computes an **additive `2–99` heuristic** (`modelType: 'heuristic'`) from same-SHA retry passes, PR breadth, code-change overlap (case-insensitive), and clean-branch oscillations; infrastructure transients (`ETIMEDOUT`, exit code `137`) score `2`. *(It is **not** a calibrated Bayesian posterior — tracked as `BE-INFO-23`.)*

## 11. GitHub Integration

- **Authentication (`app-auth.ts`, `user-auth.ts`):** GitHub App installation JWTs (`GITHUB_APP_ID` required in production) with validated cached installation tokens; user login via GitHub OAuth (`read:user,user:email` only).
- **Webhooks (`routes/webhooks.ts`):** Raw-body `HMAC-SHA256` signature check, strict positive-integer ID checks (`installationId`, `githubRepoId`, `githubRunId`, `githubJobId`), durable delivery deduplication, and production `422` payload validation.
- **Resource sync (`sync-service.ts`, `github-sync.processor.ts`):** Runs asynchronously via the durable outbox with `active_sync_request_id` CAS fencing, envelope-encrypted staged tokens (`HOPPER_ENCRYPTION_KEY`), cross-workspace ownership checks, worker-time membership re-verification, and scrubbed error persistence.
- **API client & rate limiter (`api-client.ts`, `rate-limiter.ts`):** Enforces HTTPS/no-creds/no-loopback in production, cancels 3xx redirect bodies, validates finite `x-ratelimit-*` headers, and bounds pagination.
- **PR reporting (`pr-reporter.ts`):** Strict `repoFullName`, `prNumber`, and `runId` validation, scrubbed Check Run summaries/annotations/errors, and retryable sticky PR comment updates.

## 12. PostgreSQL Durable Queue and Workers

Hopper provides **at-least-once delivery with idempotent side effects** using PostgreSQL 16 alone (no Redis/BullMQ):

```mermaid
stateDiagram-v2
    [*] --> pending: enqueue() w/ idempotency_key
    pending --> processing: claim() FOR UPDATE SKIP LOCKED
    processing --> completed: complete() + completeProcessedEvent()
    processing --> failed: fail() CTE (attempts < max_attempts)
    failed --> pending: backoff elapsed (available_at <= NOW())
    processing --> dead: fail() CTE (attempts >= max_attempts) + DLQ insert
    processing --> pending: reap expired lock + clear in_flight claim
    dead --> pending: requeueDeadLetter() atomic CTE
```

- **Crash-safe deduplication (`0034`):** `hopper_processed_events` tracks `status` (`in_flight` with 10-minute lease vs `completed`). If a worker dies (`SIGKILL`/OOM), reaping clears only uncompleted `in_flight` claims while preserving `completed` rows, eliminating silent job loss.
- **Atomic failure & dead-letter transition:** `PostgresJobStore.fail()` executes a single fenced CTE updating status, computing exponential backoff with jitter, and inserting into `hopper_job_dead_letters` when `status = 'dead'`.
- **Lease fencing:** `fail()`, `retry()`, `processQueuedJob()`, and `renewLease()` fence on `workerId`; expired leases cannot self-resurrect.
- **Production cron consumer (`routes/cron.ts`):** `POST /api/cron/queue-drain` (every 15 min via `vercel.json`, `CRON_SECRET` bearer) reaps expired locks/claims, drains up to `QUEUE_DRAIN_BATCH` (`1..100`), prunes coordination (`24h`) and operational records (`90d`), reconciles expired AI budget reservations, and dispatches operational alerts.

## 13. Security Architecture

- **GitHub OAuth & session security:** Double-submit `HttpOnly; SameSite=Lax` OAuth state cookie (`Secure` in production, scoped to `/api/auth/github/callback`), HMAC signature + expiry + constant-time compare, durable single-use replay claim, strict `emailVerified: true` from `/user/emails`, HttpOnly cookie-only browser sessions (zero `localStorage`/`sessionStorage` JWT persistence), and durable SHA-256 session revocation (`hopper_revoked_tokens`, cached locally only after DB commit). `dev-login` is refused on production and preview environments.
- **Headers, CORS & request hardening:** `x-powered-by` disabled, `Content-Security-Policy` headers, strict `CORS_ALLOWED_ORIGINS` allowlist in production (wildcard refused), CSRF origin protection (bypassed only for non-empty `Bearer` tokens), prototype-pollution sanitization, bounded JSON bodies (`MAX_REQUEST_BODY`, default `1mb`), and validated `x-request-id` correlation headers.
- **SSRF defense (`ssrf-guard.ts`):** Blocks private, link-local, metadata, NAT64 (`64:ff9b::/96`), 6to4 (`2002::/16`), IPv4-compatible IPv6, and trailing-dot hostnames.
- **Webhook & operational auth:** HMAC-SHA256 on webhooks; `CRON_SECRET`/`METRICS_TOKEN` via `timingSafeEqual`, failing closed with `503` when unset.
- **Credential & database security:** Production enforces verified TLS (with embedded Supabase Root 2021 CA for `*.supabase.{co,com}`), rejects missing/default `JWT_SECRET` and retired `0008` `hopper_app` credentials (`SEC-003`), and stores staged GitHub tokens encrypted with `HOPPER_ENCRYPTION_KEY`.
- **Secret scanning:** `python3 scripts/ci/verify-no-committed-secrets.py` and tracked-`.env` checks run clean. `npm audit --omit=dev --audit-level=high` reports `0` vulnerabilities.

## 14. Multi-Tenant Isolation and RBAC

```mermaid
flowchart LR
    Req["Authenticated Request\n(JWT Cookie / Bearer)"] --> Auth["requireAuth\nVerify JWT + Revocation"]
    Auth --> Profile["Resolve UserProfile\nby immutable sub / linked identity"]
    Profile --> RBAC["Workspace Membership & Role Check\n(owner | admin | member | viewer)"]
    RBAC --> Repo["Tenant-Scoped Queries\n(workspace_id / org_id / repo_id)"]
    Repo --> RLS["PostgreSQL 16 RLS\n(40/40 public tables enabled)"]
```

- **App-layer authorization:** Platform admin allowlists (`HOPPER_FEEDBACK_ADMIN_USER_IDS`, `HOPPER_SECURITY_REVIEWER_USER_IDS`) match immutable IDs only (never mutable `username`). Workspace member mutations execute under `pg_advisory_xact_lock` with `actorIsOwner` checks. Repository/organization linking uses compare-and-set `expectedWorkspaceId` and propagates `workspace_id` to leaf tables. Background sync workers re-verify non-viewer membership at execution time.
- **Database kernel RLS (`0005`–`0008`, `0032`, `0033`):** All `40` `public` tables have RLS enabled (`29/40` `FORCE RLS`). Zero `anon`/`authenticated` table grants and zero `PUBLIC`/`anon`/`authenticated` custom function `EXECUTE` grants. Migration `0033` blocks cross-tenant `NULL`-workspace repository inserts and `user_profiles` privilege self-escalation under `hopper_app`.

> **Important architectural note (`BE-018`, High — partially mitigated):** Express does not yet call `withTenantContext()`/`withWorkspaceContext()` per request. Today, Express enforces tenant isolation in application code while RLS protects PostgREST/Supabase roles and `0032` grants `hopper_app` write access to AI system tables. If production connects strictly as `hopper_app`, complete `withTenantContext` wiring and `organizations` write policies before GA.

## 15. Database Architecture and Migrations

- **Engine:** PostgreSQL **16.16** + `pgvector` **1.0.0** (`40` `public` tables, `140` indexes, `69` RLS policies in local verified database).
- **Migrations:** **34 forward-only, idempotent SQL files** (`0001_initial_schema.sql` through `0034_queue_processed_events_lease_and_recovery.sql`) — `33` transactional plus non-transactional `0002_hnsw_index.sql`.
  - `0032_database_hardening_and_indexes.sql`: Revokes `PUBLIC:EXECUTE` on custom functions, adds AI telemetry `hopper_app` write policies, adds 7 hot FK/lookup indexes, drops 2 duplicate indexes.
  - `0033_tenant_rls_hardening.sql`: Closes cross-tenant `NULL`-workspace repo insert and `user_profiles` privilege self-escalation under RLS.
  - `0034_queue_processed_events_lease_and_recovery.sql`: Adds `in_flight`/`completed` status + lease recovery to `hopper_processed_events`.
- **Connection pooling (`db/client.ts`):** Runtime uses `DATABASE_URL` (`DB_POOL_MAX`, default `10`, bounded `1..50`), `statement_timeout`/`query_timeout` `15s`, `idle_in_transaction_session_timeout` `30s`, `connectionTimeoutMillis` `10s`. DDL migrations require `DIRECT_URL` in production.
- **Role separation:** `npm run migrate` validates `HOPPER_APP_PASSWORD` length (`>= 16`) pre-flight and clears `ALTER ROLE hopper_app PASSWORD NULL` on failure. Non-Supabase vanilla PG16 containers must run `node scripts/ci/bootstrap-pg-roles.mjs` before migrating (fails at `0022` otherwise).
- **Retention:** Bounded 90-day pruning via `hopper_prune_operational_records` and `hopper_prune_extended_records`, plus 24-hour queue coordination pruning, invoked by `/api/cron/queue-drain`.

## 16. API Overview

The Express gateway registers **19 router modules** (`69` route handlers) plus health and root probes:

| Prefix | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public | Liveness/readiness across DB, coordination, and queue (`5s` cache when healthy) |
| `/api/auth` | Mixed | GitHub OAuth start/callback, `dev-login` (non-prod only), `logout`, `session`, `me`, `age-attestation`, `supabase/sync`, `sync`, `sync-status`, internal `github/token` |
| `/api/webhooks` | HMAC-SHA256 | GitHub webhook ingress (`POST /api/webhooks/github`) |
| `/api/cron` | `CRON_SECRET` | `POST /api/cron/queue-drain`, `POST /api/cron/alert-dispatch` (`503` if unset) |
| `/api/metrics` | `METRICS_TOKEN` / `CRON_SECRET` | Operational HTTP, DB, queue, AI gateway, alert, and proposed SLO snapshot (`503` if unset) |
| `/api/dashboard` | Session | Workspace overview KPIs and pulse |
| `/api/workspaces` | Session + RBAC | Workspace CRUD, switching, and advisory-locked membership management |
| `/api/organizations` | Session + RBAC | Organization lookup and workspace linking |
| `/api/repositories` | Session + RBAC | Repository listing, detail, and CAS workspace linking |
| `/api/failures` | Session + RBAC | Failure history and detail inspection |
| `/api/diagnose` | Session + RBAC | Diagnosis history and ad-hoc diagnosis |
| `/api/signatures` | Session + RBAC | Canonical failure signature lookup, timelines, and flakiness |
| `/api/telemetry` | Session + RBAC | Workspace-scoped queue/dead-letter telemetry overview |
| `/api/onboarding` | Session | Onboarding lifecycle state |
| `/api/user` | Session | Authenticated profile management |
| `/api/notifications` | Session | User notifications |
| `/api/feedback` | Session | Bug reports & feature requests (auth-gated `3 MB` attachment uploads) |
| `/api/security-reports` | Session | Private security disclosure submissions |
| `/api/admin/feedback`, `/api/admin/security-reports` | Platform Allowlist | Triage endpoints guarded by immutable user ID allowlists |

Non-webhook/cron mutations enforce a shared database-backed rate limiter (`180/60s` per client IP; tighter limits on auth routes).

## 17. Project Directory Structure

```text
Hopper/
├── backend/
│   ├── Dockerfile                   # Multi-stage node:20-alpine container image
│   ├── package.json                 # Backend workspace manifest & scripts
│   ├── src/
│   │   ├── cli/                     # hopper CLI (doctor, migrate, simulate, lifecycle, serve)
│   │   ├── db/                      # Pool, TLS, migrator, repositories/
│   │   ├── engine/                  # Ingestion, normalization, intelligence, diagnosis, workflow
│   │   ├── lib/                     # ai/, github/, parser/, moat/, security/, observability/, workspaces/
│   │   ├── queue/                   # PostgresJobStore, InMemoryJobStore, consumer, coordination
│   │   ├── server/                  # app.ts, index.ts, middleware/, routes/ (19 routers)
│   │   └── workers/                 # worker-entry.ts & processors/
│   ├── supabase/migrations/         # 34 forward-only SQL migrations (0001–0034)
│   └── tests/                       # 68 Vitest test files (530 tests)
├── frontend/
│   ├── app/                         # Next.js 16.5 App Router pages
│   ├── src/                         # api/, components/, features/, lib/, store/, styles/
│   └── e2e/                         # Playwright E2E + axe-core + visual baselines
├── scripts/
│   ├── ci/                          # bootstrap-pg-roles.mjs, verify-no-committed-secrets.py
│   └── local/                       # start.mjs, start-prod.mjs, stop.mjs, status.mjs, doctor.mjs, validate.mjs
├── docs/                            # Canonical architecture, operations, security, project & audit docs
│   └── audit/backend/               # 13-phase backend audit deliverables (MASTER_BACKEND_AUDIT.md, etc.)
├── .github/workflows/               # ci.yml, database-migrations.yml, security.yml
├── .env.example                     # Authoritative combined environment template
├── docker-compose.yml               # Local PostgreSQL 16 + pgvector container
└── vercel.json                      # Multi-service deployment + */15 queue-drain schedule
```

## 18. Prerequisites

- **Node.js** `>= 20` (with npm workspaces)
- **Docker** & **Docker Compose** (for local PostgreSQL 16 + `pgvector`)
- **Optional:** GitHub App / OAuth credentials (live repo sync & webhooks) and Groq / NVIDIA NIM API keys (live AI diagnosis)

## 19. Local Development Setup

```bash
# 1. Clone and install workspace dependencies
git clone https://github.com/johan-droid/Hopper.git
cd Hopper
npm install

# 2. Configure local environment files
cp .env.example backend/.env
cp frontend/.env.example frontend/.env   # optional: Supabase Auth / custom API URL

# 3. Start PostgreSQL 16 + pgvector and check environment
npm run infra:up
npm run doctor

# 4. Apply forward-only migrations (0001–0034)
# Note: on a brand-new vanilla Docker DB without Supabase roles, run once first:
# node scripts/ci/bootstrap-pg-roles.mjs
npm run migrate

# 5. Start API + local worker + Next.js frontend
npm run dev
```

Default local endpoints:
- **Frontend:** `http://localhost:5173`
- **Backend API:** `http://localhost:3000`
- **Health check:** `http://localhost:3000/api/health`

Stop all orchestrated services with `npm run stop`; check status with `npm run status`.

## 20. Environment Variable Configuration

Use `.env.example` (root) as the authoritative reference. Real secrets belong in git-ignored `backend/.env` or Vercel Project Settings — never in `NEXT_PUBLIC_*` / `VITE_*`.

| Variable Group | Keys | Local Offline | Production |
|---|---|---|---|
| Runtime & CORS | `NODE_ENV`, `PORT`, `APP_URL`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`, `MAX_REQUEST_BODY`, `AUTO_MIGRATE` | Optional defaults | `FRONTEND_URL` & strict `CORS_ALLOWED_ORIGINS` **required**; set `AUTO_MIGRATE=false` |
| Database | `DATABASE_URL`, `DIRECT_URL`, `DB_POOL_MAX`, `HOPPER_APP_PASSWORD` | Local Docker default | `DATABASE_URL` (pooled `hopper_app`, TLS) **required**; keep `DIRECT_URL` off runtime |
| Auth & Crypto | `JWT_SECRET`, `SUPABASE_JWT_SECRET`, `SUPABASE_JWT_PUBLIC_KEY`, `SUPABASE_URL`, `HOPPER_ENCRYPTION_KEY` | Dev default works | Non-default JWT secret/key & `HOPPER_ENCRYPTION_KEY` **required** |
| GitHub App / OAuth | `GITHUB_APP_ID`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET`, `GITHUB_APP_PRIVATE_KEY` | Optional (mock/dev-login) | `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET` **required** |
| Queue & Ops | `QUEUE_STORE`, `QUEUE_TRANSPORT`, `COORDINATION_BACKEND`, `QUEUE_DRAIN_BATCH`, `WORKER_CONCURRENCY`, `CRON_SECRET`, `METRICS_TOKEN`, `ALERT_WEBHOOK_URL`, `DISCORD_WEBHOOK_URL` | `QUEUE_STORE=postgres`, `QUEUE_TRANSPORT=off` | Set `CRON_SECRET` & `METRICS_TOKEN` (`/api/cron/*` and `/api/metrics` return `503` if unset) |
| AI Gateway | `AI_PROVIDER`, `AI_MODEL`, `EMBEDDING_MODEL`, `GROQ_API_KEY`, `NVIDIA_NIM_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_ENABLE_GROQ`, `AI_ENABLE_NVIDIA_NIM`, `AI_ENABLE_PAID_FALLBACK`, `AI_ROUTING_MODE`, `AI_MAX_RETRIES`, `AI_MAX_TOKENS_PER_TASK`, `AI_MAX_ORCHESTRATION_STEPS`, `AI_MAX_TOOL_CALLS`, `AI_MAX_CONCURRENT_REQUESTS`, `AI_ENABLE_PROVIDER_TELEMETRY`, `AI_MONTHLY_BUDGET_USD`, `AI_REQUEST_TIMEOUT_MS`, `AI_RETRY_INITIAL_DELAY_MS`, `AI_OVERALL_DEADLINE_MS` | `AI_PROVIDER=mock` works offline | Live provider key **required** (`AI_PROVIDER=mock` rejected) |
| Frontend (public) | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_DMCA_AGENT_*`, `VITE_*` aliases | Optional | Set `NEXT_PUBLIC_DMCA_AGENT_*` before accepting public content |

*(Note: `backend/.env.example` omits `FRONTEND_URL` and `AUTO_MIGRATE`; prefer root `.env.example` until synced.)*

## 21. Database Setup and Migration Instructions

```bash
# Start PostgreSQL 16 + pgvector
npm run infra:up

# Bootstrap Supabase-equivalent roles on vanilla Docker PG16 (CI/fresh DBs only)
node scripts/ci/bootstrap-pg-roles.mjs

# Apply migrations (forward-only, idempotent: 0001–0034)
npm run migrate

# Optional: inspect database/queue health directly
docker exec -i hopper-postgres psql -U postgres -d hopper_db \
  -c "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';" \
  -c "SELECT status, count(*) FROM hopper_job_queue GROUP BY status;"
```

For production/staging credential rotation of `hopper_app` (`SEC-003`), follow [`docs/security/CREDENTIAL_ROTATION_RUNBOOK.md`](docs/security/CREDENTIAL_ROTATION_RUNBOOK.md). Never edit already-applied migrations.

## 22. Development Commands

| Command | Description |
|---|---|
| `npm run dev` | Full-stack orchestrator (API + worker + Next.js frontend) |
| `npm run dev:backend` | Express API only (`tsx watch`) |
| `npm run dev:frontend` | Next.js frontend only |
| `npm run dev:worker` | Local polling durable queue worker (`-- --once` drains one batch) |
| `npm run status` / `npm run stop` | Inspect / terminate local Hopper processes |
| `npm run doctor` | Environment, DB, and configuration preflight |
| `npm run infra:up` / `infra:down` / `infra:reset` | Manage local PostgreSQL 16 + `pgvector` container |
| `npm run migrate` | Run forward-only database migrations (`0001`–`0034`) |
| `npm run lint` / `npm run typecheck` | Strict TypeScript across backend & frontend |
| `npm test` | Backend Vitest suite (`68` files / `530` tests) |
| `npm run test:frontend` | Frontend Vitest suite (`15` files / `116` tests) |
| `npm run test:local` | Local orchestrator reliability suite (`48` checks) |
| `npm --prefix backend run test:smoke` | Backend smoke test (`2` checks) |
| `npm --prefix frontend run test:e2e` | Playwright browser E2E (desktop + mobile + `axe-core`) |
| `npm run build` | Production build (backend `tsup` + frontend `next build --webpack`) |
| `npm run build:backend` / `build:frontend` | Build a single workspace |
| `npm --prefix backend run simulate -- -s timeout` | Offline CI simulation (`jest`, `timeout`, or `oom`) |
| `npm --prefix backend run lifecycle` | Automated 8-stage SDLC lifecycle runner |

## 23. Testing and Verification

Verified on branch `audit/phase-04-auth-session-security` (`13/13` standalone backend audit phases complete; local PostgreSQL 16.16 + `pgvector` 1.0.0):

| Gate | Command | Verified Result |
|---|---|---|
| TypeScript | `npm run lint` | **PASS** (backend `4.6s`, frontend `1.8s`, `0` errors) |
| Backend suite | `npm test` | **PASS** (**68/68** files, **530/530** tests, `33.16s`) |
| Audit regression suite | `backend/tests/backend-deep-audit.test.ts` | **PASS** (**41/41** tests, `494ms`) |
| Frontend unit suite | `npm run test:frontend` | **PASS** (**15/15** files, **116/116** tests) |
| Local orchestrator | `npm run test:local` | **PASS** (**48/48** passed, `0` failed) |
| Backend smoke | `npm --prefix backend run test:smoke` | **PASS** (**2/2** passed) |
| Production builds | `npm run build:backend` & `npm run build:frontend` | **PASS** (backend ESM `119ms` / DTS `9.1s`; Next.js 16.5 `25/25` static pages, `17s`) |
| Prod-parity smoke | `node backend/dist/server/index.js` (`NODE_ENV=production`, `AUTO_MIGRATE=false`) | **PASS** (`/api/health` `200 healthy`, `/api/metrics` & `/api/cron/queue-drain` `503` w/o token, `CSP` & `x-request-id` set, `SIGTERM` exit `0`) |
| Dependency audit | `npm audit --omit=dev --audit-level=high` | **PASS** (`0` vulnerabilities) |
| Secret hygiene | `python3 scripts/ci/verify-no-committed-secrets.py` | **PASS** (`0` committed secrets, `0` tracked `.env` files) |
| Ephemeral DB & backup drills | Disposable `pgvector/pgvector:pg16` | **PASS** (fresh, repeat, concurrent, rollback, restart, `pg_dump -Fc`/`pg_restore` parity) |

**Distinction from live verification:** All AI gateway and GitHub integration tests above use deterministic mocks/fixtures offline. Playwright browser E2E (`119 passed, 1 skipped` in the earlier Dec 15, 2026 run) was **not** re-run during the backend-only audit pass. Live Vercel deployment, live GitHub App webhooks/API calls, live Groq/NVIDIA NIM inference, live alert webhook delivery, and production Supabase PITR have **not** been exercised.

## 24. Deployment Architecture

- **Multi-service Vercel config (`vercel.json`):**
  - `services.backend` (`root: "backend"`, `runtime: "container"`, built from `backend/Dockerfile`, `CMD ["node", "dist/server/index.js"]`).
  - `services.frontend` (`root: "frontend"`, `framework: "nextjs"`).
  - Rewrites `/api/(.*)` and `/auth` to `backend`; `/(.*)` to `frontend`.
  - Scheduled job `queue-drain`: `POST /api/cron/queue-drain` every 15 minutes (`*/15 * * * *`).
- **CI workflows (`.github/workflows/`):**
  - `ci.yml`: Quality gate (typecheck, local tests, migrations, backend/frontend tests, builds), Playwright E2E, fresh + repeat migration validation, Vercel config check, and security gate. *(Triggers on `main`, `migration/**` pushes, and PRs to `main`.)*
  - `database-migrations.yml`: Fresh + re-apply idempotency validation.
  - `security.yml`: `npm audit --omit=dev --audit-level=high`, secret scanner, Gitleaks working-tree scan, tracked `.env` check, and security-header grep gates.
- Deployment is performed by Vercel Git integration; CI is verification-only. See [`docs/deployment/VERCEL_DEPLOYMENT_RUNBOOK.md`](docs/deployment/VERCEL_DEPLOYMENT_RUNBOOK.md) and [`docs/deployment/VERCEL_ROLLBACK_RUNBOOK.md`](docs/deployment/VERCEL_ROLLBACK_RUNBOOK.md).

## 25. Free-Tier Infrastructure Considerations

Hopper is designed to operate without paid subscriptions or mandatory billing dependencies. See [`docs/deployment/FREE_TIER_CAPABILITIES.md`](docs/deployment/FREE_TIER_CAPABILITIES.md) for current quota notes:

- **Vercel Hobby:** Edge/web hosting and container/function execution for evaluation; scheduled cron replaces non-standard queue push triggers.
- **Supabase Free:** `500 MB` PostgreSQL + `pgvector`, RLS, Auth (`50k` MAU), connection pooler (port `6543`). Projects pause after 7 days of inactivity.
- **GitHub Free:** GitHub Apps, OAuth, and webhook ingress at zero cost (`5,000` req/hr authenticated API rate limit).
- **Groq Free / NVIDIA NIM Eval Catalog:** OpenAI-compatible inference tiers with automatic circuit-breaker failover; NVIDIA NIM catalog access is evaluation-only without guaranteed production SLA. Paid providers (Anthropic/OpenAI) remain disabled by default.

## 26. Troubleshooting

- **Fresh Docker DB fails at migration `0022` (`role "anon" does not exist`):** Vanilla `pgvector/pgvector:pg16` lacks Supabase roles. Run `node scripts/ci/bootstrap-pg-roles.mjs` before `npm run migrate`.
- **`GET /api/metrics` or `POST /api/cron/queue-drain` returns `503`:** Expected fail-closed behavior when `METRICS_TOKEN`/`CRON_SECRET` is unset. Set them in `backend/.env` or Vercel env.
- **Production boot rejects `AI_PROVIDER=mock`:** Expected. Configure a real provider key (`GROQ_API_KEY` or `NVIDIA_NIM_API_KEY`) when `NODE_ENV=production`.
- **Production boot rejects `DATABASE_URL` (`SEC-003`):** The retired baseline `hopper_app` password from migration `0008` is blocked in production. Rotate it using [`docs/security/CREDENTIAL_ROTATION_RUNBOOK.md`](docs/security/CREDENTIAL_ROTATION_RUNBOOK.md).
- **`POST /api/auth/dev-login` returns `403`:** Disabled whenever `NODE_ENV=production` or `VERCEL_ENV` is `production`/`preview`.
- **Port `3000` or `5173` already in use:** Run `npm run status` and `npm run stop` to clean up stale local processes.

## 27. Known Limitations and Outstanding Risks

Release-blocking gates and open notes from the 13-phase backend audit ([`docs/audit/backend/REMAINING_RISKS.md`](docs/audit/backend/REMAINING_RISKS.md)):

- **`BE-018` (High, partially mitigated):** `withTenantContext()` / `withWorkspaceContext()` are not yet wired into Express routes; decide runtime DB role strategy before connecting exclusively as `hopper_app`.
- **`SEC-003` (Operator gate):** Rotate `hopper_app` credential out-of-band on Staging and Production Supabase.
- **`OPS-DR` & live integrations:** Production Supabase PITR, live GitHub App webhooks/API calls, live Groq/NVIDIA NIM calls, and `ALERT_WEBHOOK_URL` delivery remain unverified.
- **Container & config notes:** `backend/Dockerfile` currently runs as `root` (add `USER node` in a hardening pass); `backend/.env.example` omits `FRONTEND_URL`/`AUTO_MIGRATE`; `docs/operations/OPERATIONAL_RUNBOOK.md` still cites `0001–0021` and `54/385` tests; `NEXT_PUBLIC_DMCA_AGENT_*` must be set once a Designated Agent is registered at `dmca.copyright.gov`.
- **Flakiness model (`BE-INFO-23`):** `flakiness-engine.ts` uses an additive `2–99` heuristic rather than a calibrated Bayesian posterior.
- **SSRF DNS rebinding (`BE-INFO-01`):** Full IP pinning requires an `undici` dispatcher (deferred; outbound hosts remain allowlisted with strict redirect handling).
- **Supabase `user_metadata.provider_id` (`BE-INFO-02`):** Verify Supabase Auth locks user mutation of `provider_id`.

## 28. Roadmap

| Status | Milestone |
|---|---|
| Done | Core engine, bounded log pipeline, fingerprinting, heuristic flakiness, sticky PR reporting |
| Done | PostgreSQL durable outbox, crash-safe `in_flight` claim recovery (`0034`), atomic DLQ replay |
| Done | Multi-provider AI gateway (Groq/NIM/deterministic), budget controller, grounding checks |
| Done | 13/13 standalone backend security, reliability & deployment audit phases (`BE-001`–`BE-066`) |
| Next | Clear staging/production gates (`BE-018`, `SEC-003`, Supabase PITR, live GitHub App / AI / alert verification) |
| Future | Non-root container `USER node`, calibrated Beta-Binomial flakiness history, automated fix PRs |

See [`docs/project/ROADMAP.md`](docs/project/ROADMAP.md) and [`docs/project/CURRENT_STATE.md`](docs/project/CURRENT_STATE.md).

## 29. Contributing

- Follow [`AGENTS.md`](AGENTS.md) and [`docs/development/CONTRIBUTING.md`](docs/development/CONTRIBUTING.md).
- Run `npm run lint`, `npm test`, `npm run test:frontend`, and `npm run build` before submitting changes.
- Keep database migrations forward-only and idempotent in `backend/supabase/migrations/` (never edit already-applied migrations).
- Never commit secrets, real credentials, or `.env` files.

## 30. License

Apache License 2.0 — see [`LICENSE`](LICENSE).

---

### Authoritative Documentation Index

- **13-Phase Backend Audit:** [`MASTER_BACKEND_AUDIT.md`](docs/audit/backend/MASTER_BACKEND_AUDIT.md) · [`FINAL_SECURITY_ASSESSMENT.md`](docs/audit/backend/FINAL_SECURITY_ASSESSMENT.md) · [`DATABASE_AND_MIGRATION_REPORT.md`](docs/audit/backend/DATABASE_AND_MIGRATION_REPORT.md) · [`BACKEND_RELIABILITY_REPORT.md`](docs/audit/backend/BACKEND_RELIABILITY_REPORT.md) · [`REMEDIATION_SUMMARY.md`](docs/audit/backend/REMEDIATION_SUMMARY.md) · [`REMAINING_RISKS.md`](docs/audit/backend/REMAINING_RISKS.md) · [`FINAL_VERIFICATION_LEDGER.md`](docs/audit/backend/FINAL_VERIFICATION_LEDGER.md)
- **Architecture:** [`SYSTEM_OVERVIEW.md`](docs/architecture/SYSTEM_OVERVIEW.md) · [`ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) · [`AI_GATEWAY.md`](docs/architecture/AI_GATEWAY.md) · [`DATA_MODEL.md`](docs/architecture/DATA_MODEL.md) · [`INTEGRATIONS.md`](docs/architecture/INTEGRATIONS.md)
- **Operations & Security:** [`OPERATIONAL_RUNBOOK.md`](docs/operations/OPERATIONAL_RUNBOOK.md) · [`DISASTER_RECOVERY.md`](docs/operations/DISASTER_RECOVERY.md) · [`ALERTING_AND_SLO.md`](docs/operations/ALERTING_AND_SLO.md) · [`CREDENTIAL_ROTATION_RUNBOOK.md`](docs/security/CREDENTIAL_ROTATION_RUNBOOK.md) · [`SECURITY_OVERVIEW.md`](docs/security/SECURITY_OVERVIEW.md)
- **Deployment & Guides:** [`FREE_TIER_CAPABILITIES.md`](docs/deployment/FREE_TIER_CAPABILITIES.md) · [`VERCEL_DEPLOYMENT_RUNBOOK.md`](docs/deployment/VERCEL_DEPLOYMENT_RUNBOOK.md) · [`GETTING_STARTED.md`](docs/development/GETTING_STARTED.md) · [`TESTING.md`](docs/development/TESTING.md) · [`ADR_INDEX.md`](docs/decisions/ADR_INDEX.md)
