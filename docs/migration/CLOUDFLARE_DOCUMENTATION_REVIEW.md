# Hopper — Official Cloudflare Documentation Audit (Phase 2)

> **Phase:** 2 — Official Cloudflare Documentation Review  
> **Source Authority:** `developers.cloudflare.com` (verified via live documentation search on December 5, 2026)  
> **Reviewed Tooling Version:** `wrangler 4.171.0`

---

## 1. Workers Configuration (`wrangler.jsonc`) & Compatibility Dates
- **Format:** Official Cloudflare docs recommend JSONC (`wrangler.jsonc`) with `"$schema": "./node_modules/wrangler/config-schema.json"`.
- **Node.js Compatibility:**
  - `compatibility_flags: ["nodejs_compat"]` unlocks Node.js core APIs (`node:crypto`, `node:http`, `node:events`, `node:async_hooks`, `node:buffer`, `node:stream`) required by Express and `pg`.
  - For `compatibility_date >= 2026-08-04`, Cloudflare enables Node.js compatibility (`nodejs_compat` + `nodejs_compat_v2`) and `process.env` population (`nodejs_compat_populate_process_env`) automatically; setting explicit `"compatibility_flags": ["nodejs_compat"]` remains backward-safe across older Wrangler schemas too.
- **Multi-Environment Overrides:** Top-level `"env": { "staging": {...}, "production": {...} }` configures isolated Worker names, variables, Hyperdrive IDs, Queue bindings, and routes deployed via `npx wrangler deploy --env <env>`.

## 2. Express on Cloudflare Workers (`cloudflare:node`)
- **HTTP Bridge:** `cloudflare:node` provides two official integration primitives:
  1. `httpServerHandler({ port })` — Direct `fetch` export when HTTP is the only handler.
  2. `handleAsNodeRequest(port, request)` — Bridges incoming Worker `Request` to a virtual `http.createServer(app).listen(port)` server **inside** an object export `{ fetch, scheduled, queue }` so Express coexists with Cron Triggers, Queue consumers, and `env.ASSETS.fetch(request)`.
- **Pattern Choice for Hopper:** Hopper requires HTTP (`fetch`), Cron (`scheduled`), Static Assets fallback (`env.ASSETS`), and optional Queues (`queue`) in a cohesive Worker -> **`handleAsNodeRequest`** is the verified official pattern.

## 3. Workers Static Assets & SPA Hosting
- **Configuration block (`assets`):**
  - `"directory"`: Path to Vite production build output (`frontend/dist`).
  - `"binding": "ASSETS"`: Exposes asset fetcher on `env.ASSETS`.
  - `"not_found_handling": "single-page-application"`: Serves `/index.html` with `200 OK` for client-side routes (`/app/overview`, `/login`, `/app/failures/:id`) that do not match static files.
  - `"run_worker_first": ["/api/*", "/auth"]`: Invokes Worker script before static asset lookup for API routes and OAuth entrypoints; unmatched paths bypass Worker compute completely at Cloudflare's edge.
- **Custom Headers (`_headers`):** Placed in the static assets directory (e.g., `frontend/public/_headers`, copied into `frontend/dist/_headers`) to emit `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Content-Security-Policy`, and immutable cache headers on hashed `/assets/*`.
- **Vite Integration:** `@cloudflare/vite-plugin` supports unified `vite` + `workerd` development/build, or Vite can build `frontend/dist` directly for Wrangler `assets.directory`.

## 4. Cloudflare Hyperdrive + PostgreSQL (`node-postgres` / `pg`)
- **Driver Requirement:** Official Hyperdrive docs require `pg >= 8.16.3` (`8.11.4` had a URL parsing defect; repo lockfile already resolves `8.23.1`, and `backend/package.json` will pin `^8.16.3`).
- **Connection Pattern:** In Cloudflare Workers, avoid retaining a global cross-request `pg.Pool` across requests because Workers cannot share active TCP sockets safely across independent isolate request contexts. Instead:
  - Instantiate a short-lived `pg.Client({ connectionString: env.HYPERDRIVE.connectionString })` per request lifecycle, connect, execute (including transactions/RLS `SET LOCAL`), and call `client.end()` in `finally`.
  - Hyperdrive manages the persistent connection pool and query caching at Cloudflare's edge toward Supabase PostgreSQL.
- **DDL / Migrations:** Do NOT run schema migrations through Hyperdrive in production Workers; keep `npm run migrate` using `DIRECT_URL` from Node/CI.

## 5. Cloudflare Queues & Cron Triggers
- **Cloudflare Queues:**
  - Configured via `"queues": { "producers": [...], "consumers": [...] }`.
  - Producer calls `await env.CI_EVENTS_QUEUE.send(message)` (`await` ensures durability ack).
  - Consumer exports `async queue(batch, env, ctx)` iterating `batch.messages`, calling `message.ack()` on completion/dedup or `message.retry({ delaySeconds })` on backoff/lock contention.
  - Note: Cloudflare Queues requires a Workers Paid plan in production; Hopper must retain the **PostgreSQL Durable Outbox (`POSTGRES_OUTBOX`) as an always-working baseline** and treat Cloudflare Queues push as an optional pluggable accelerator enabled when the binding is configured.
- **Cron Triggers:**
  - Configured via `"triggers": { "crons": ["*/5 * * * *"] }` (UTC 5-field cron).
  - Handled via `async scheduled(controller, env, ctx)` calling existing idempotent `reapExpired()`, `drainQueue()`, and `pruneCoordination()`.
  - Locally testable with `wrangler dev --test-scheduled` (`GET /cdn-cgi/local/scheduled`).

## 6. Secrets, Local Vars, Observability & Limits
- **Secrets & Env:** Never put secrets in `wrangler.jsonc` `vars`. Use `npx wrangler secret put <KEY> [--env <env>]` in production and git-ignored `.dev.vars` for local `wrangler dev`.
- **Observability:** `"observability": { "enabled": true, "head_sampling_rate": 1 }` routes structured console logs and uncaught exceptions to Workers Logs.
- **Worker Execution Model Notes:** Network `fetch()` and Hyperdrive I/O wait time does not count against CPU-time limits, keeping AI API calls (`GROQ_API_KEY`, `NVIDIA_NIM_API_KEY`, GitHub logs) and Postgres transactions cleanly within Worker CPU budgets while requiring bounded timeouts (`AI_REQUEST_TIMEOUT_MS`) and no unbounded synchronous loops.
