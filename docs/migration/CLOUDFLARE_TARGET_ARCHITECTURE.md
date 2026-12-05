# Hopper — Target Cloudflare Architecture Design (Phase 3)

> **Phase:** 3 — Target Cloudflare Architecture  
> **Updated:** December 5, 2026  
> **Architecture Model:** Unified Cloudflare Worker (Express via `cloudflare:node`) + Workers Static Assets + Hyperdrive + Cron Trigger / Optional Cloudflare Queues

---

## 1. Topology Overview

Hopper consolidates its two Vercel services (`backend` container + `frontend` Next.js) into a **single unified Cloudflare Worker deployment** (`hopper`) preserving single-origin cookies, zero cross-origin CORS exposure, and atomic preview/production releases:

```mermaid
graph TD
    subgraph External ["External Clients & SaaS Integrations"]
        USER[Developer Browser]
        GH[GitHub App & Actions]
        ST[Stripe Webhooks]
        SUPA_AUTH[Supabase Auth]
        AI[Groq · NVIDIA NIM · OpenAI · Anthropic]
    end

    subgraph CF ["Cloudflare Unified Origin (wrangler.jsonc)"]
        EDGE[Cloudflare Edge + _headers Security/CSP]
        ASSETS["Workers Static Assets<br/>(frontend/dist SPA · not_found_handling: single-page-application)"]
        WORKER["Cloudflare Worker Entry (backend/src/worker.ts)<br/>run_worker_first: ['/api/*', '/auth']"]
        EXPRESS["Express 4 Gateway (createApp via cloudflare:node handleAsNodeRequest)"]
        CRON["Cron Trigger (scheduled: '*/5 * * * *')<br/>Reap locks + drainQueue()"]
        QUEUE["Optional Cloudflare Queue<br/>(CI_EVENTS_QUEUE + queue() consumer)"]
        HD["Cloudflare Hyperdrive (env.HYPERDRIVE)"]
    end

    subgraph DB ["Supabase PostgreSQL 16 + pgvector"]
        PG[(Pooled Runtime Connection)]
        OB[(hopper_job_queue · Durable Outbox)]
        DLQ[(hopper_job_dead_letters)]
        CORE[(Tenants · Signatures · Reports · RLS)]
    end

    USER -->|GET /*, /app/*| EDGE
    EDGE -->|Static files & SPA index.html| ASSETS
    USER -->|"/api/*, /auth"| WORKER
    GH -->|POST /api/webhooks/github| WORKER
    ST -->|POST /api/webhooks/stripe| WORKER

    WORKER -->|fetch()| EXPRESS
    EXPRESS -->|env.CI_EVENTS_QUEUE.send() optional| QUEUE
    QUEUE -->|batch -> handleQueueMessage()| EXPRESS
    CRON -->|scheduled() -> reapExpired + drainQueue| HD

    EXPRESS -->|AsyncLocalStorage pg.Client| HD
    HD --> PG
    PG --> OB
    PG --> DLQ
    PG --> CORE

    WORKER -->|Web fetch()| AI
    WORKER -->|Web fetch()| GH
    WORKER -->|Web fetch()| ST
```

---

## 2. Architecture Decisions & Design Trade-offs

### 2.1 Why Unified Worker + Workers Static Assets (Single Origin)
- **Alternative Considered:** Separate Cloudflare Pages project + standalone API Worker across subdomains.
- **Chosen Option:** Single Cloudflare Worker (`name: "hopper"`) with `"assets": { "directory": "frontend/dist", "binding": "ASSETS", "not_found_handling": "single-page-application", "run_worker_first": ["/api/*", "/auth"] }`.
- **Rationale:**
  1. Preserves Hopper's **same-origin `HttpOnly; SameSite=Lax` cookie (`hopper_session`)** without cross-subdomain cookie sharing or relaxed CORS.
  2. Cloudflare serves static assets directly at the edge (`frontend/dist`) **without** billing Worker invocations except for routes matching `run_worker_first`.
  3. One `wrangler.jsonc`, one `wrangler deploy`, one preview environment.

### 2.2 Backend Express Bridge (`cloudflare:node` `handleAsNodeRequest`) vs Rewrite to Hono
- **Decision:** Keep Express `createApp()` (`backend/src/server/app.ts`) intact and host it inside `backend/src/worker.ts` using Cloudflare's `cloudflare:node` `handleAsNodeRequest` (`createServer(app).listen(8080)`).
- **Rationale:**
  1. Zero risk of route regression across 11 Express routers, custom `rawBody` HMAC capture (`verify` hook on `express.json`), Zod validation, and `ApiError` error middleware.
  2. Keeps `npm test` (48 files / 347 backend Vitest tests), `backend/src/server/index.ts` (local dev), and `backend/Dockerfile` (container rollback) 100% functional from one single codebase.
  3. Allows `backend/src/worker.ts` to export `{ fetch, scheduled, queue }` cleanly on one Worker.

### 2.3 Frontend Migration: Next.js Shell -> Vite + React Router SPA
- **Decision:** Build `frontend/` with Vite (`vite build` -> `frontend/dist`) activating the already-present `frontend/src/app/App.tsx` (`createBrowserRouter`) and `frontend/src/main.tsx`, replacing `/login` and `/signup` route components with `<AuthScreen mode="signin" | "signup" />` for exact visual and behavioral parity.
- **Rationale:**
  1. Inspecting `frontend/` confirmed Next.js was only acting as a thin App Router wrapper over a pure client-side React SPA (`frontend/src/features/*` already imports `react-router-dom` and aliases it via `router-compat.tsx`).
  2. Avoiding OpenNext avoids heavyweight server-bundle shims and matches native Cloudflare Workers Static Assets directly.
  3. Self-hosted fonts (`Inter-latin.woff2` and `JetBrainsMono-latin.woff2`) move from `next/font/local` to standard `@font-face` declarations in `frontend/src/styles/globals.css`, keeping Playwright typography metrics deterministic.
  4. `frontend/app/` is left untouched during initial cutover or cleaned up strictly without breaking existing functionality — `package.json` `build` runs `vite build`.

### 2.4 Database Layer: Hyperdrive + Request-Scoped `pg.Client`
- **Problem:** A module-level singleton `pg.Pool` is unsafe in Cloudflare Workers because TCP I/O sockets created in one request context cannot reliably serve another request context.
- **Solution (`backend/src/db/client.ts`):**
  1. Upgrade `pg` spec to `^8.16.3`.
  2. Introduce `AsyncLocalStorage<DatabaseExecutor>` (`runWithDatabaseExecutor`).
  3. On each Worker invocation (`fetch`, `scheduled`, `queue`), create a request-scoped `HyperdriveDatabaseExecutor` wrapping `env.HYPERDRIVE?.connectionString || env.DATABASE_URL` that opens a `pg.Client` lazily on first query (or transaction) inside the request and calls `client.end()` cleanly when the request finishes (`finally`).
  4. Local Node (`server/index.ts`, CLI `migrate`, tests) continues using `pg.Pool` / `InMemory` tests transparently without touching Hyperdrive.
  5. `migrator.ts` remains Node CLI-only (`DIRECT_URL`).

### 2.5 Queue & Scheduling Architecture: Dual Outbox + Cron Trigger (+ Optional Cloudflare Queues)
- **Problem:** Vercel deployment had `@vercel/queue` (already stripped by user's uncommitted edit in favor of `hopper_job_queue` + `startWorkers()` in container). On Cloudflare Workers, long-lived `setInterval` loops do NOT persist across requests.
- **Solution:**
  1. **System of Record Unchanged:** `hopper_job_queue` (`FOR UPDATE SKIP LOCKED`), `hopper_job_dead_letters`, `hopper_processed_events`, `hopper_diagnosis_locks`, and `hopper_webhook_deliveries` stay canonical in PostgreSQL.
  2. **Cron Trigger (`scheduled()`):** Runs periodically (e.g., `*/5 * * * *`) inside `backend/src/worker.ts` to call `reapExpired()`, `drainQueue()`, and `pruneCoordination()` (same logic as `/api/cron/queue-drain`).
  3. **Optional Cloudflare Queues (`env.CI_EVENTS_QUEUE`):** When `QUEUE_TRANSPORT=cloudflare` (or `auto` when `CI_EVENTS_QUEUE` binding exists), `enqueueWorkflowJob()` publishes a push wake-up message after transactional Postgres insert, and `queue(batch, env, ctx)` runs `handleQueueMessage()` immediately with `message.ack()` / `message.retry()` + Postgres outbox state sync. When no Queue binding is attached (e.g., Workers Free tier), `enqueueWorkflowJob()` commits cleanly to `postgres-outbox` (`ctx.waitUntil` drain or Cron drainer picks it up).
  4. **Local Container / Dev Preserved:** `backend/src/server/index.ts` retains `WORKER_IN_PROCESS` support so `npm run dev` and `backend/Dockerfile` continue draining seamlessly.

### 2.6 Policy & Documentation Supersession Plan
- Because `AGENTS.md` §2 and ADR-003 previously recorded Cloudflare's earlier removal, Phase 11 & Phase 13 will update:
  - `ADR-009` in `docs/decisions/ADR_INDEX.md` (superseding ADR-001, ADR-003, and ADR-008: Unified Cloudflare Workers + Static Assets + Hyperdrive)
  - `.github/workflows/ci.yml` (replacing `vercel-config` Cloudflare-prohibition check with `cloudflare-config` validation of `wrangler.jsonc` & `_headers` while keeping `vercel.json` valid for rollback)
  - `scripts/local/doctor.mjs` & `AGENTS.md` retired-artifact notes.
