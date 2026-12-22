# Hopper Backend Reliability Report

**Branch:** `audit/backend-deep-inspection`  
**Date:** 2026-12-22  
**Deployment Model:** Vercel multi-service (`services.backend` Docker container + `services.frontend` Next.js 16)

---

## 1. Serverless & Container Execution Model (Verified)
- `vercel.json` routes `/api/(.*)` and `/auth` to `services.backend` (`runtime: "container"`, `backend/Dockerfile` → `CMD ["node", "dist/server/index.js"]`).
- **No dependency on a persistent local worker:** Production queue draining runs through `vercel.json` `schedules.queue-drain` (`*/15 * * * *` `POST /api/cron/queue-drain`, authenticated with `CRON_SECRET`).
- Each cron invocation executes:
  1. Reaping expired job locks & `in_flight` processed-event claims (`0034`)
  2. Claiming & draining up to `QUEUE_DRAIN_BATCH` (`1..100`) jobs via `FOR UPDATE SKIP LOCKED`
  3. Pruning queue coordination (`24h`), operational telemetry (`90d`), and extended records (`90d`)
  4. Best-effort `reconcileExpiredReservations()` (`BE-060`, returned as `budgetReconciled`)
  5. Best-effort `dispatchOperationalAlerts()` (`hopper_alert_state` dedupe/cooldown/escalation)
- **Graceful HTTP lifecycle (`BE-014`):** `keepAliveTimeout = 61_000`, `headersTimeout = 65_000`, `requestTimeout = 120_000`; `SIGTERM`/`SIGINT` drains `server.close()` (10s bounded timer + `closeIdleConnections()`), then closes the DB pool. Verified live: `SIGTERM` exits `0`.

## 2. Durable PostgreSQL Queue & Crash Recovery
- **Delivery guarantee:** At-least-once with idempotent side effects — no false exactly-once assumption.
- **Crash recovery (`BE-039` / `0034`):** Distinguishes `in_flight` (10m lease) from `completed` in `hopper_processed_events`. A worker `SIGKILL`/OOM no longer causes permanent `duplicate_ignored` silent job loss; reaping clears `in_flight` claims while preserving `completed` rows.
- **Atomic failure & DLQ (`BE-040`):** Single-statement CTE transitions job status + computes exponential backoff/jitter + inserts dead-letter row when `status = 'dead'` (eliminates split-write loss) with `scrubSecrets()` applied.
- **Lease fencing (`BE-006`, `BE-041`, `BE-043`):** `fail()`, `retry()`, `processQueuedJob()`, and `renewLease()` fence on `workerId` (`lock_expires_at > NOW()` prevents expired-lease resurrection); `cron.ts` uses `crypto.randomUUID()` for `workerId`; `maxAttempts` clamped `1..20`, `WORKER_CONCURRENCY` clamped `1..50`, `QUEUE_DRAIN_BATCH` clamped `1..100`.
- **DLQ recovery (`BE-042`):** Atomic `requeueDeadLetter()` CTE clears DLQ row, clears processed-event claim, and resets job to `pending` (`attempts = 0`).

## 3. GitHub Integration & Webhook Reliability
- **Sync fencing (`BE-033`):** `markSyncing()`, `markCompleted()`, and `markTerminalFailure()` fence on `active_sync_request_id`; stale queued jobs return `duplicate_ignored`.
- **Resilience (`BE-034`, `BE-035`, `BE-036`, `BE-037`, `BE-038`):**
  - Production `generateAppJwt()` rejects unset `GITHUB_APP_ID` (closes `BE-INFO-06`); `getInstallationToken()` validates non-empty tokens & finite `expires_at`.
  - Rate-limit header parsing rejects `NaN`/non-positive reset epochs; 3xx hops cancel intermediate response bodies.
  - Verified offline across `401`/`403`/`404`/`410`/`429`/`502`/`503` + `AbortError` timeouts, pagination interruption (`page=1` → `page=2` `503`), and sticky PR comment retry (`503` → `PATCH`).
  - Webhook `422` guard enforces positive integers (`installationId`, `githubRepoId`, `githubRunId`, `githubJobId`).

## 4. CI Log Ingestion, Fingerprinting & AI Gateway
- **Bounded log streaming (`BE-047`, closes `BE-INFO-04`):** Chunked `Uint8Array.set()` ring buffer processes **10 MB in `3.06 ms`** with **`0.57 MB` heap delta**, preserving 64 KB head + 256 KB tail.
- **Parser accuracy (`BE-046`):** Reserves tail 8 exit-summary lines before anchor windows; strips OSC/NUL/bidi/bare `\r`; detects `cargo` and `playwright`.
- **Fingerprinting & flakiness (`BE-050`, `BE-051`, `BE-053`, `BE-054`, `BE-INFO-23`):** Fixed `pid`→`port` collision and `\b/tmp` regex; normalized `/github/workspace` & `node_modules/.pnpm`; enforced `1536`-dim embeddings; verified additive heuristic (`2–99`, `modelType: 'heuristic'`, not Bayesian posterior).
- **AI Gateway (`BE-055`, `BE-056`, `BE-057`, `BE-060`):**
  - Hard caps: `AI_MAX_RETRIES` `0..5`, concurrency `1..100`, request timeout `<= 120s`, overall deadline `<= 300s`.
  - Provider chain: `groq` → `nvidia-nim` → deterministic fallback (`isFallback: true`, explicit `failureCodes`). Paid providers (`anthropic`/`openai`) are opt-in only.
  - Transient `429`/`503`/`504` retry bodies cancelled in `provider-runner.ts`.
  - `AiBudgetController`: live PG 6-way concurrent race admitted exact `2` / rejected `4`; negative/NaN token clamp prevents spend credits; duplicate settle idempotent; `reconcileExpiredReservations()` wired to cron.

## 5. Observability & Alerting
- **Metrics & alerts (`BE-058`, `BE-059`):** `GET /api/metrics` fails closed (`503`/`401`), scrubs all error messages, and shares `buildMetricsSnapshot()` with `dispatchOperationalAlerts()`. `COOLDOWN_MS` clamped `>= 0`; `!res.ok` retry bodies cancelled.
- **Single-instance note:** HTTP latency/5xx telemetry is process-local (acceptable for current deployment scale; note explicitly in SLO reviews).
- **External channel note:** `ALERT_WEBHOOK_URL`/`DISCORD_WEBHOOK_URL` is not configured in local env; production channel test is a staging gate. Also note `docs/operations/OPERATIONAL_RUNBOOK.md` still cites `0001`–`0021` and `54/385` tests (update in next doc sync).
