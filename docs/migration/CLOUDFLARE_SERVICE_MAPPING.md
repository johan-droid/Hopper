# Hopper — Vercel → Cloudflare Service Mapping (Phase 1)

> **Phase:** 1 — Vercel Dependency Audit  
> **Updated:** December 5, 2026

---

## 1. Platform & Runtime Inventory

| Current Component | Vercel Mechanism / Artifact | Target Cloudflare Mechanism | Migration Action |
|---|---|---|---|
| **Unified Origin & Routing** | `vercel.json` (`services.backend` + `services.frontend` + rewrites `/api/(.*)`, `/auth`, `/(.*)`) | Unified **Cloudflare Worker + Workers Static Assets** (`wrangler.jsonc` with `assets.run_worker_first: ["/api/*", "/auth"]`) | Replace `vercel.json` routing with `wrangler.jsonc` + Worker `fetch` router (`vercel.json` kept untouched for rollback until cutover, CI updated) |
| **Backend API Server** | Express 4 container (`backend/Dockerfile`, `node:20-alpine`) + legacy `/api/index` serverless normalization | Express 4 `createApp()` hosted in Cloudflare Worker via `cloudflare:node` (`handleAsNodeRequest` / `createServer`) with `nodejs_compat` | Add Worker adapter entrypoint (`backend/src/worker.ts`); keep `backend/src/server/index.ts` for local Node/Docker dev |
| **Frontend Hosting & SPA Routing** | Next.js 16.5 App Router (`frontend/app/`, `next.config.mjs` rewrites `/api/:path*`, `frontend/vercel.json` security headers) | **Vite React SPA + Workers Static Assets** (`assets.directory`, `assets.not_found_handling: "single-page-application"`, `_headers` security headers) | Restore Vite SPA entrypoint (`index.html`, `vite.config.ts`), migrate `@font-face` + `AuthScreen` `Link` off `next/*`, keep existing Vitest + Playwright suites green |
| **Database Connection Pooling** | `pg.Pool` connecting to `DATABASE_URL` (Supabase pooler port 6543) / `DIRECT_URL` | **Cloudflare Hyperdrive** (`env.HYPERDRIVE.connectionString`) + request-scoped `pg.Client` fallback to `DATABASE_URL` | Bump `pg` spec to `^8.16.3`, add request-scoped executor bridge (`AsyncLocalStorage`) for Hyperdrive while keeping `pg.Pool` for local Node/CLI migrations |
| **Async Job Queue** | PostgreSQL durable outbox (`hopper_job_queue`) + removed `@vercel/queue` (`transport.ts`) in user's in-progress diff | **PostgreSQL durable outbox** (`hopper_job_queue` remains system of record) + optional **Cloudflare Queues** push accelerator (`CI_EVENTS_QUEUE`) + `queue()` batch consumer | Build transport-agnostic queue adapter supporting `POSTGRES_OUTBOX` + `CLOUDFLARE_QUEUE` (`env.CI_EVENTS_QUEUE`) when bound |
| **Scheduled Queue Reaping / Drain** | `/api/cron/queue-drain` protected by `CRON_SECRET` | **Cloudflare Cron Triggers** (`triggers.crons`) invoking `scheduled()` handler directly + keeping `/api/cron/queue-drain` HTTP endpoint | Export `scheduled()` in Worker entrypoint calling `reapExpired()`, `drainQueue()`, `pruneCoordination()` |
| **Telemetry & Health Reporting** | `VERCEL_ENV`, `VERCEL_REGION`, `VERCEL_URL` in `backend/src/server/app.ts`; `@vercel/analytics` (removed in user diff) | Cloudflare Workers Logs / Observability (`observability.enabled: true`), `CF_ENVIRONMENT` / `NODE_ENV`, `APP_URL`, `cf-ray` | Replace `VERCEL_*` reads with platform-agnostic `APP_ENV` / `CLOUDFLARE_ENV` / `CF_REGION` fallbacks; enable `observability` in `wrangler.jsonc` |
| **Response Security Headers** | `frontend/vercel.json` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Content-Security-Policy`) + Express `securityHeadersMiddleware` | `frontend/public/_headers` (for Workers Static Assets) + Express `securityHeadersMiddleware` (for API/Worker responses) | Mirror identical CSP & OWASP headers in `_headers` for edge static asset responses |
| **External Systems (Unchanged)** | Supabase Auth + Postgres/pgvector, GitHub App/OAuth, Stripe, Groq, NVIDIA NIM, OpenAI, Anthropic | Same external SaaS providers | Update OAuth/webhook URLs only on cutover |

---

## 2. Explicit Code & Configuration Findings from Audit

### 2.1 Removed/Pending User Changes (Preserved)
- `@vercel/queue`, `@vercel/node`, and `@vercel/cli-config` already removed from `backend/package.json` in uncommitted working tree.
- `@vercel/analytics` already removed from `frontend/package.json`.
- `backend/src/queue/transport.ts` deleted; `backend/src/queue/ci-queue.ts`, `webhooks.ts`, `.env.example`, `backend/.env.example`, `scripts/local/config.mjs`, and `.github/workflows/ci.yml` updated toward brokerless PostgreSQL outbox + `WORKER_IN_PROCESS`.

### 2.2 Remaining Vercel References Found Across Repository
1. `package.json` (root): `"build:vercel"`, `"vercel:build"`, `"vercel:dev"`, `"overrides": { "@vercel/cli-config": "^0.3.8" }`
2. `vercel.json` & `frontend/vercel.json`: Multi-service deployment & HTTP header config
3. `backend/src/server/app.ts`:
   - Line 7, 133, 143: Comments/logic for `/api/index` rewrite normalization (`options.serverless`)
   - Line 242–243: `environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development'`, `region: process.env.VERCEL_REGION || null`
   - Line 311: `const frontendUrl = process.env.FRONTEND_URL || process.env.VERCEL_URL || 'http://localhost:5173'`
4. `frontend/next.config.mjs`: `/api/:path*` rewrite and Turbopack alias (`react-router-dom` -> `router-compat.tsx`)
5. `frontend/app/layout.tsx`, `frontend/app/app/page.tsx`, `frontend/app/app/settings/page.tsx`, `frontend/src/features/auth/AuthScreen.tsx`: Next.js imports (`next/font/local`, `next/navigation`, `next/link`)
6. `frontend/playwright.config.ts`: `webServer.command` runs `npm run build && npx next start --hostname 127.0.0.1 --port 4173`
7. `.github/workflows/ci.yml`: `vercel-config` job enforces `vercel.json` and explicitly rejects Cloudflare files (`wrangler.toml`, `deploy/cloudflare`, `frontend/public/_redirects`, `frontend/public/_headers`)
8. `scripts/local/doctor.mjs`, `scripts/local/logger.mjs`, `scripts/local/config.mjs`, `scripts/ci/verify-deployment.sh`: Vercel branding and retired-Cloudflare check
9. Documentation & UI copy: `AGENTS.md`, `README.md`, `docs/decisions/ADR_INDEX.md`, `docs/deployment/VERCEL_*`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/features/settings/BillingPage.tsx`, `frontend/src/features/marketing/landing/integrations.tsx`, `frontend/src/features/integrations/IntegrationsPage.tsx`, `frontend/src/api/schema.ts`

### 2.3 Node.js Runtime Coupling Audit (`backend/src/`)
- **`node:crypto`:** Used across auth, HMAC verification, fingerprinting, Stripe, AI gateway (`gateway.ts`, `agent-orchestrator.ts`). Supported in Cloudflare Workers via `nodejs_compat`.
- **`node:fs` & `node:path`:** Used ONLY in `backend/src/db/migrator.ts` and `backend/src/cli/` (`hopper.ts`, `lifecycle.ts`). **Not** imported by `createApp()` (`backend/src/server/app.ts`) — safe! (Migrations remain Node CLI-only `npm run migrate` / GitHub Actions, NOT Worker boot.)
- **`node:child_process`:** Used ONLY in `backend/src/cli/lifecycle.ts` — **not** reachable from HTTP Worker.
- **`pg` (`8.23.1` installed; `^8.13.1` declared):** Must declare `^8.16.3` in `backend/package.json` for Hyperdrive support and switch Worker runtime DB calls from global `pg.Pool` reuse to request-scoped `pg.Client` / Hyperdrive connection strings (`AsyncLocalStorage` context).
- **Timers (`setInterval` / `setTimeout`):**
  - `startWorkers()` in `backend/src/workers/index.ts` uses `setInterval` — must ONLY run in Node CLI/container (`backend/src/server/index.ts`, `worker-entry.ts`), NEVER inside the Cloudflare Worker!
  - `oauthStateCache` cleanup `setTimeout(..., 600_000)` in `backend/src/server/routes/auth.ts` is harmless when skipped in Workers, because `verifySignedOAuthState()` uses stateless HMAC-SHA256 verification.
- **Process globals (`process.uptime()`, `process.env`):** With `nodejs_compat` (`compatibility_date >= 2026-08-04` or `nodejs_compat_populate_process_env`), `process.env` is populated from Worker vars/secrets and `.dev.vars`, and `process.uptime()` exists in `node:process` polyfill (or we guard safely).
