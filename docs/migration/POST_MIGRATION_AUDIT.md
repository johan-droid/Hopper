# Hopper — Post-Migration Independent Audit Report

> **Audit Target:** Branch `feat/cloudflare-migration` (initial migration commit `2d062b2`, remediated on HEAD after `main` @ `9a8321a`)  
> **Auditor:** Independent Post-Migration Engineering & Infrastructure Audit  
> **Audit Date:** December 5, 2026  
> **Governance Policy:** `AGENTS.md`, Vercel rollback preservation (`vercel.json` / `https://hopper-rho.vercel.app`)

---

## 1. Git & Change Integrity Verification (Task 1)

| Check | Result | Evidence |
|---|---|---|
| **Branch Ancestry** | **PASS** | `git merge-base main HEAD` -> `9a8321ae2760785d4f597ed3182b0f5c9bb7b6df`; clean branch off `main` |
| **Pre-Existing 15 User Files Preserved** | **PASS** | Verified in `git diff --name-status main..HEAD`: `backend/src/queue/transport.ts` deleted, `backend/src/server/index.ts` retains `startWorkers()` / `stopWorkers()` with `WORKER_IN_PROCESS !== 'false'`, `.env.example` / `backend/.env.example` / `scripts/local/config.mjs` / queue tests preserved |
| **Unrelated Work Exclusion** | **PASS** | No unrelated feature branches (`feat/motion-hardening` @ `d3fb7a3`) mixed in; clean scope across Wrangler, Worker/DB/Queue adapters, Vite SPA, CI, and `docs/` |
| **Secret Exposure & Tracked Artifacts** | **PASS** | `verify-no-committed-secrets.py` reported `ZERO COMMITTED SECRETS DETECTED`; `.env`, `.dev.vars`, `.wrangler/`, `dist/` remain git-ignored |

---

## 2. Critical Defects Uncovered & Remediated

Independent verification of commit `2d062b2` uncovered **five real defects** that invalidated claims in the initial migration report:

### Defect 1 (`CRITICAL`): `CloudflareSocket is not a constructor` in `workerd` PostgreSQL Runtime
- **Finding:** Testing real Postgres inside `wrangler dev` (`workerd`) against `DATABASE_URL` failed on **every** Postgres query (`"error": "CloudflareSocket is not a constructor"`). `backend/scripts/build-worker.mjs` bundled `pg` without `conditions: ['workerd', 'worker']`, causing `pg-cloudflare` to resolve `"default": "./dist/empty.js"` instead of `"workerd": "./esm/index.mjs"` (`cloudflare:sockets`).
- **Remediation:** Added `conditions: ['workerd', 'worker']` in [backend/scripts/build-worker.mjs](file:///home/ashutoshsahoo/Downloads/Hopper-fresh/backend/scripts/build-worker.mjs). Verified live in `wrangler dev` (`workerd`): `/api/health` connected to PostgreSQL 16.15 + `pgvector` cleanly (`16ms` latency), 6/6 concurrent uncached GitHub webhook `POST` requests succeeded (`202 queued`), and `scheduled()` cron claimed/completed the queued job inside `workerd`.

### Defect 2 (`CRITICAL`): All 5 GitHub Actions CI Jobs Failed on `2d062b2` (`npm ci` + `cloudflare-config`)
- **Finding:** Checking `gh run view 47498675685` revealed **all 5 jobs failed**:
  1. `Cloudflare Config Validation` checked `cfg.main !== "backend/src/worker.ts"` while `wrangler.jsonc` used `"backend/dist/worker.js"`.
  2. All `npm ci` jobs on Node 20 (`npm 10.8.2`) aborted with `Missing: vitest@4.1.12 from lock file` because `wrangler`'s `@cloudflare/workers-utils` declares optional peerDependency `vitest: "^4.1.0 || ^5.0.0"`, which `npm 10` attempted to enforce despite root using `vitest@2.1.9`.
  3. `backend/package-lock.json` and `frontend/package-lock.json` were stale after workspace package updates (`pg` `^8.16.3`, removed `@vercel/*`).
- **Remediation:** Updated `NODE_VERSION: '24'` (`npm 11`) across `.github/workflows/ci.yml`, `security.yml`, and `database-migrations.yml`; accepted `backend/dist/worker.js` in `cloudflare-config`; regenerated `backend/package-lock.json` and `frontend/package-lock.json`.

### Defect 3 (`HIGH`): Hyperdrive-Only Production Deployments Would Fail Boot Without `DATABASE_URL`
- **Finding:** `validateRuntimeConfig()` (`backend/src/server/app.ts`) and `getJobStore()` (`backend/src/queue/job-store.ts`) required `process.env.DATABASE_URL` in production, throwing if an operator bound `env.HYPERDRIVE` without also duplicating a `DATABASE_URL` secret.
- **Remediation:** Updated `syncWorkerEnv()` in [backend/src/worker.ts](file:///home/ashutoshsahoo/Downloads/Hopper-fresh/backend/src/worker.ts) to propagate `env.HYPERDRIVE.connectionString` into `process.env.DATABASE_URL` when Hyperdrive is bound. Covered by unit test in `backend/tests/cloudflare-worker-adapters.test.ts`.

### Defect 4 (`HIGH`): Cloudflare Queue Push Consumer Bypassed Outbox Attempt & Lease Tracking
- **Finding:** `handleCloudflareQueueBatch` (`backend/src/queue/cloudflare-queue.ts`) executed pushed messages without acquiring the PostgreSQL `hopper_job_queue` row lease (`attempts` stayed `0`), risking Cron/Queue double-claim races and preventing retries from reaching `max_attempts` -> `hopper_job_dead_letters`.
- **Remediation:** Added atomic `claimById(id, workerId, lockSeconds)` on `PostgresJobStore` & `InMemoryJobStore` (`backend/src/queue/job-store.ts`) and wired `handleCloudflareQueueBatch` to acquire the lease before execution (`terminal` -> immediate `ack`, `busy` -> `retry({ delaySeconds: 10 })`, `claimed` -> execute + `complete`/`fail`). Covered by unit test.

### Defect 5 (`LOW`): Transient Audit Artifact & Undetected Vercel Auth Protection
- **Finding:** `npm --prefix backend run lifecycle` still mentions legacy strings ("BullMQ", "Redis" in printed summary banners) and writes `backend/LIFECYCLE_REPORT.md` to disk; removed transient report cleanly before commit. Also verified `https://hopper-rho.vercel.app` is protected by Vercel Authentication (HTTP `302`).

---

## 3. Runtime, Concurrency & PostgreSQL Isolation Audit (Tasks 3 & 4)

- **Request Isolation (`AsyncLocalStorage` across `cloudflare:node`):** Verified with 6 parallel uncached `POST /api/webhooks/github` requests inside live `wrangler dev` (`workerd`): all 6 returned `202 queued` with independent PostgreSQL writes and zero `Cannot perform I/O on behalf of a different request` errors.
- **Per-Request Client Mutex & RLS:** `createRequestScopedClientExecutor` (`backend/src/db/client.ts`) lazily connects one `pg.Client` per invocation, serializes queries/transactions via `runExclusive`, executes `withTenantContext()` inside an explicit transaction (`SELECT set_config('request.jwt.claim.sub', $2, true)`), and closes cleanly in `finally`.
- **Subrequest & Timeout Posture:** Webhook ingestion persists to `hopper_job_queue` and returns `202` before heavy log streaming/LLM inference executes asynchronously in Cron `scheduled()` or Queue `queue()`, respecting Workers subrequest and CPU budgets.
