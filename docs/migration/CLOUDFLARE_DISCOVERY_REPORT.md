# Hopper — Cloudflare Migration Discovery Report (Phase 0)

> **Phase:** 0 — Repository & Infrastructure Discovery  
> **Repository:** `johan-droid/Hopper` (<https://github.com/johan-droid/Hopper>)  
> **Workspace Path:** `/home/ashutoshsahoo/Downloads/Hopper-fresh`  
> **Discovered On:** December 5, 2026 (`2026-12-05T13:29:46+05:30`)  
> **Current Phase Status:** Phase 0 Complete (Application code unmodified during Phase 0)

---

## 1. Repository State & Working Tree Preservation

| Property | Observed Value |
|---|---|
| **GitHub Repository** | `johan-droid/Hopper` (`repoId: 1444770603`, owner ID `178462671`) |
| **Default / Current Branch** | `main` (`origin/main`) |
| **HEAD Commit** | `9a8321a` — `docs(readme): correct commands, record CI evidence, add layout` |
| **Additional Local Branch** | `feat/motion-hardening` (`d3fb7a3`) |
| **Package Manager / Runtime** | `npm` workspaces (`backend`, `frontend`), Node.js `v24.22.1` (`engines.node: ">=20"`) |
| **Governance Policy Note** | `AGENTS.md` §2 and ADR-003 currently prohibit Cloudflare/Wrangler/Redis/BullMQ; `.github/workflows/ci.yml` (`vercel-config`) and `scripts/local/doctor.mjs` currently guard against `wrangler.toml`, `deploy/cloudflare`, `frontend/public/_redirects`, and `frontend/public/_headers`. Because the user explicitly commissioned this Vercel → Cloudflare migration, those guards and governance docs will be superseded during implementation Phases 3–13 (not in Phase 0). |

### Uncommitted User Changes Detected & Preserved
The following 15 pre-existing working-tree changes were observed on `main` prior to Phase 0 and are preserved untouched:
- **Removed Vercel Queue / Node / Analytics bindings in progress by user:**
  - `M backend/package.json` (removed `@vercel/queue`, `@vercel/node`, and `@vercel/cli-config` override)
  - `M frontend/package.json` (removed `@vercel/analytics`)
  - `M package-lock.json`
  - `D backend/src/queue/transport.ts`
  - `M backend/src/queue/ci-queue.ts` (removed `publishQueueMessage` transport publishing)
  - `M backend/src/queue/index.ts`
  - `M backend/src/server/index.ts` (added `startWorkers()` / `stopWorkers()` controlled by `WORKER_IN_PROCESS !== 'false'`)
  - `M backend/src/server/routes/webhooks.ts` (always returns `delivery: 'postgres-outbox'`)
  - `M .env.example`, `M backend/.env.example`, `M scripts/local/config.mjs`, `M .github/workflows/ci.yml` (replaced `QUEUE_TRANSPORT` with `WORKER_IN_PROCESS`)
  - `M backend/tests/phase14-adversarial.test.ts`, `M backend/tests/queue-lifecycle.test.ts`, `M backend/tests/queue.test.ts`

---

## 2. Codebase & Build Architecture Inventory

### 2.1 Root Workspace (`package.json`)
- Workspaces: `backend`, `frontend`
- Scripts: `dev`, `dev:frontend`, `dev:backend`, `dev:worker`, `build`, `build:backend`, `build:frontend`, `build:vercel`, `start:local`, `stop`, `status`, `doctor`, `infra:up`, `infra:down`, `infra:reset`, `migrate`, `lint`, `typecheck`, `test`, `test:backend`, `test:frontend`, `vercel:build`, `vercel:dev`
- Root `overrides`: `"@vercel/cli-config": "^0.3.8"`

### 2.2 Backend (`backend/`)
- **Framework:** Express 4 (`^4.21.1`) + TypeScript (`^5.6.3`) + Zod (`^4.6.7`)
- **Build (`backend/tsup.config.json`):** `tsup` bundling ESM + DTS for `src/cli/hopper.ts`, `src/server/index.ts`, `src/workers/worker-entry.ts`, `src/index.ts` (`target: node20`)
- **Container (`backend/Dockerfile`):** `node:20-alpine` multi-stage container running `node dist/server/index.js`
- **API Entry (`backend/src/server/app.ts`):** Pure Express factory `createApp()` mounting:
  - `/api/health`, `/api/onboarding`, `/api/auth`, `/api/billing`, `/api/webhooks`, `/api/diagnose`, `/api/dashboard`, `/api/signatures`, `/api/repositories`, `/api/workspaces`, `/api/user`, `/api/cron`
- **Node Builtins / Native Libraries Used in `backend/src/`:**
  - `node:crypto` (`auth.ts`, `webhooks.ts`, `coordination.ts`, `fingerprinter.ts`, `stripe-handler.ts`, `user-auth.ts`, `app-auth.ts`, `embeddings.ts`, `budget-controller.ts`, `gateway.ts`, `agent-orchestrator.ts`)
  - `node:fs`, `node:path` (`db/migrator.ts`, `cli/hopper.ts`, `cli/lifecycle.ts`)
  - `node:child_process` (`cli/lifecycle.ts` only — local dev/SDLC CLI)
  - `pg` (`^8.13.1`, TCP socket connection pool in `backend/src/db/client.ts`)
  - `express`, `dotenv`
- **Notice:** `backend/api/` does **not** exist in the current repository (multi-service Vercel deployment uses `services.backend` with `runtime: "container"` via `backend/Dockerfile`).

### 2.3 Frontend (`frontend/`)
- **Active Build & Framework:** Next.js `^16.5.0` App Router (`next dev` / `next build` / `next start`) with React `^19.3.1`, Tailwind CSS `^3.4.14`, TanStack Query v5, Zustand v5.
- **Next.js App Router Routes (`frontend/app/`):**
  - Public: `/`, `/login`, `/auth`, `/signup`, `/not-found`
  - Authenticated App (`/app/*`): `/app`, `/app/overview`, `/app/repositories`, `/app/repositories/[repositoryId]`, `/app/activity`, `/app/failures/[failureId]`, `/app/investigations`, `/app/investigations/[signatureId]`, `/app/diagnoses`, `/app/trends`, `/app/integrations`, `/app/settings`, `/app/settings/general`, `/app/settings/members`, `/app/settings/security`, `/app/settings/billing`
- **Hybrid SPA / Vite Coexistence:**
  - `frontend/src/app/App.tsx` already implements the complete `react-router-dom` `createBrowserRouter` route tree (matching all routes above, plus `/login/callback`).
  - `frontend/src/main.tsx` exists (`ReactDOM.createRoot`).
  - `frontend/src/features/*` still imports `react-router-dom` (`frontend/next.config.mjs` aliases `react-router-dom` -> `./src/lib/router-compat.tsx`).
  - **Minimal Next-specific couplings identified:**
    - `frontend/app/layout.tsx` uses `next/font/local` and `Metadata`
    - `frontend/src/features/auth/AuthScreen.tsx` imports `next/link`
    - `frontend/app/app/page.tsx` and `frontend/app/app/settings/page.tsx` import `next/navigation`
    - `frontend/index.html` does **not** currently exist (would be needed if restoring a Vite SPA build).
    - `frontend/vite.config.ts` currently holds only the Vitest configuration (`vitest/config`) and a comment noting Next.js owns builds and `/api` rewrites.

### 2.4 Database & Migrations (`backend/supabase/`)
- **Engine:** PostgreSQL 16 + `pgvector` (Docker local via `docker-compose.yml`, Supabase Cloud in production)
- **Migrations (`backend/supabase/migrations/`):** Forward-only SQL `0001_initial_schema.sql` through `0016_close_anonymous_access_and_cover_infrastructure_tables.sql` plus `seed.sql`
- **Durable Queue & Coordination Tables (`0010`, `0013`, `0016`):**
  - `hopper_job_queue` (PostgreSQL outbox with `FOR UPDATE SKIP LOCKED` via `hopper_claim_jobs`)
  - `hopper_job_dead_letters`
  - `hopper_webhook_deliveries`
  - `hopper_rate_limits`
  - `hopper_diagnosis_locks`
  - `hopper_processed_events`
- **Security:** `FORCE ROW LEVEL SECURITY` under `hopper_app` runtime role, zero `anon`/`authenticated` grants.

### 2.5 CI/CD Workflows (`.github/workflows/`)
- `ci.yml`: `quality-gate` (backend lint/test/build + frontend lint/test/build), `e2e` (Playwright desktop+mobile against `next start`), `migration-safety` (PostgreSQL 16 pgvector container + idempotency + no `bullmq`/`ioredis`), `vercel-config` (validates `vercel.json` + blocks Cloudflare files), `security`
- `database-migrations.yml`: Fresh + re-apply idempotency check
- `security.yml`: `npm audit --omit=dev --audit-level=high`, `scripts/ci/verify-no-committed-secrets.py`, `gitleaks`, untracked `.env` check

---

## 3. Authorized Vercel Project Metadata

Collected non-destructively via `vercel whoami`, `vercel project ls`, `vercel domains ls`, `vercel inspect https://hopper-rho.vercel.app`, and `vercel api /v9/projects/hopper`:

| Field | Verified Value |
|---|---|
| **Authenticated CLI User** | `johan-droid` (Vercel CLI `65.4.0`) |
| **Team Slug / Plan** | `johan-droids-projects` (`Hobby`) |
| **Team / Account ID** | `team_lVNwJdBNHqTE5AC2NvcXTNqf` |
| **Project Name** | `hopper` |
| **Project ID** | `prj_nlXgF5GcfmIsopOUV1ncQK9HCPTC` |
| **Vercel Framework Setting** | `services` (multi-service via `vercel.json` + `frontend/vercel.json`) |
| **Node Version Setting** | `26.x` |
| **Linked Repository** | `johan-droid/Hopper` (`repoId: 1444770603`) |
| **Production Branch** | `main` |
| **Latest Production Deployment** | `dpl_EyaPgB5NctR68WZsVGEaiwS13riP` (`Ready`, `2026-12-05T12:52:01+05:30`, region `iad1`) |
| **Production Aliases** | `https://hopper-rho.vercel.app`, `https://hopper-johan-droids-projects.vercel.app`, `https://hopper-git-main-johan-droids-projects.vercel.app` |
| **Team Custom Domain** | `graftai.tech` (Third-Party registrar, Vercel nameservers — not attached as Hopper production alias above) |
| **Local `.vercel/` Directory** | None present in repo root, `backend/`, or `frontend/` |

### Vercel Routing & Runtime Configuration (`vercel.json` + `frontend/vercel.json`)
- `services.backend`: `root: "backend"`, `runtime: "container"` (`λ services/backend/container`, 48.58MB in `iad1`)
- `services.frontend`: `root: "frontend"`, `framework: "nextjs"`
- `rewrites`: `/api/(.*)` -> `backend`, `/auth` -> `backend`, `/(.*)` -> `frontend`
- `frontend/vercel.json`: Security response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Content-Security-Policy`)

### Vercel Environment Variable Names (18 configured keys — values redacted / never read)
- `APP_URL` (`production`)
- `CORS_ALLOWED_ORIGINS` (`production`)
- `DATABASE_URL` (`production`, `preview`)
- `DIRECT_URL` (`production`, `preview`)
- `FRONTEND_URL` (`production`)
- `GITHUB_APP_CLIENT_ID` (`production`, `preview`)
- `GITHUB_APP_CLIENT_SECRET` (`production`, `preview`)
- `GITHUB_APP_ID` (`production`, `preview`)
- `GITHUB_APP_PRIVATE_KEY` (`production`, `preview`)
- `GITHUB_APP_WEBHOOK_SECRET` (`production`, `preview`)
- `GROQ_API_KEY` (`production`)
- `JWT_SECRET` (`production`)
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`production`, `preview`)
- `NEXT_PUBLIC_SUPABASE_URL` (`production`, `preview`)
- `NVIDIA_NIM_API_KEY` (`production`)
- `SUPABASE_JWT_SECRET` (`production`, `preview`)
- `SUPABASE_SECRET_KEY` (`production`, `preview`)
- `SUPABASE_URL` (`production`, `preview`)

*(Note: `AI_PROVIDER`, `CRON_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` are NOT currently configured in Vercel project env.)*

---

## 4. Authorized Cloudflare Account Metadata

| Check | Result |
|---|---|
| **Wrangler Binary** | Not installed globally or in repo (`npx wrangler@4` resolved `4.171.0`) |
| **Environment Variables (`CLOUDFLARE_*` / `CF_*`)** | None set in shell |
| **Wrangler Config (`~/.config/.wrangler/config/default.toml`)** | Present with keys `oauth_token`, `expiration_time`, `refresh_token`, `scopes`; token expired `2026-08-13T21:41:29.282Z` |
| **`wrangler whoami` Output** | `Not logged in. Your auth token has expired and could not be refreshed because the Cloudflare auth server could not be reached.` |
| **Cloudflare API (`/user`, `/accounts`, `/zones`)** | HTTP `403` (`code: 9109, message: "Invalid access token"`) |
| **Cloudflare Account ID** | **BLOCKED — unauthenticated / expired OAuth token** |
| **Existing Workers / Pages / Domains / DNS / Queues / Hyperdrive** | **BLOCKED — requires valid `wrangler login` or `CLOUDFLARE_API_TOKEN`** |

> **Truthfulness & Safety Guarantee:** No Cloudflare account ID, Worker name, Queue ID, Hyperdrive ID, or zone ID has been fabricated. Live Cloudflare provisioning and remote metadata queries remain **BLOCKED** until valid Cloudflare authentication is supplied, while all local Wrangler config, Worker runtime adapters, build/test tooling, and Miniflare/Vitest/Playwright verification can be engineered and tested locally.
