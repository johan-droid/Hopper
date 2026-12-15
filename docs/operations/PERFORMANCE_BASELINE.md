# Hopper — Performance & Capacity Baseline (`PERFORMANCE_BASELINE.md`)

> **Checkpoint:** M4-09 · **Date:** December 15, 2026 · **Scope:** measured local baseline.
> **Production load profile: UNVERIFIED — BLOCKED** (no production traffic access). All numbers
> below are local/staging-grade and are explicitly *not* production SLO evidence.

## 1. API latency (measured, local, in-process server)

Method: Node server booted via `createServer()`, sequential `fetch` with 50-request warmup,
1000 requests per endpoint, client-observed latency (includes HTTP + middleware).

| Endpoint | p50 | p95 | p99 | max | 5xx errors |
|---|---|---|---|---|---|
| `GET /api/health` | **0.56 ms** | **1.12 ms** | 1.79 ms | 6.58 ms | 0 |
| `GET /api/auth/me` (unauthenticated 401 path) | 0.46 ms | **0.85 ms** | 1.25 ms | 7.50 ms | 0 |
| `GET /api/metrics` (no token → fail-closed 503) | 0.43 ms | 0.79 ms | 1.28 ms | 4.59 ms | 0* |

\* 503 is the documented fail-closed behavior when `METRICS_TOKEN`/`CRON_SECRET` is unset —
not a fault.

**Concurrency:** `backend/tests/phase14-adversarial.test.ts` — 50 concurrent requests,
**0% error rate, p95 < 20 ms** (green in the 385-test suite).

**Verdict:** local API overhead is sub-millisecond at p95 for non-DB and auth-rejection paths —
far inside the proposed 2 s alert threshold (`ALERT_API_P95_MS`). DB-touching endpoints were
exercised by the suite rather than load-tested (gap §4).

## 2. Database capacity

| Measure | Value |
|---|---|
| Tables / indexes / foreign keys | 38 / 130 / 54 |
| Largest table | `failure_signatures` 600 kB (86 rows) — dataset is small |
| Hot query: workspace-scoped failure list (`WHERE workspace_id … ORDER BY failed_at DESC LIMIT 25`) | **0.087 ms** (EXPLAIN ANALYZE; seq scan, 85 rows filtered) |
| Runtime role | `hopper_app` with least-privilege grants (M4-01) |

Indexes present for the hot path: `idx_workflow_failures_workspace_id`,
`idx_workflow_failures_repo_date` (`repo_id, failed_at`), `idx_failures_repo_sha`.

**Capacity trigger (recorded, not preemptively implemented):** if a single workspace exceeds
~100k `workflow_failures`, the `workspace_id + failed_at DESC` sort stops being free — add a
composite index `(workspace_id, failed_at DESC)` then. Current volume is 3 orders of magnitude
below that (ponytail: no speculative index).

## 3. Frontend bundle baseline (production build)

| Measure | Value |
|---|---|
| Static JS total | **1540 kB raw / ~568 kB gzip** (js + css across all chunks) |
| CSS | 76 kB raw |
| Largest single chunk | 419 kB raw (`1a3f4vto4aslt.js`) |
| Largest CSS | 78 kB |
| Build | `next build` succeeds; routes statically prerendered (`○`) except dynamic detail routes (`ƒ`) |

**Verdict:** acceptable for an authenticated dashboard; the 419 kB chunk is the main
optimization candidate if LCP regresses (lazy-load candidate — recorded, not done: no field
Core Web Vitals data to justify restructuring yet).

## 4. Gaps (production verification BLOCKED)

1. **No production p95/p99 under real traffic** — needs Vercel Observability / metrics endpoint
   sampled in production for ≥ 7 days.
2. **No sustained load test** (queue ingestion → drain → diagnosis pipeline at target volume).
   Local concurrency test (§1) is the substitute.
3. **No Core Web Vitals field data** (LCP/INP/CLS) — requires real users on the deployed app.
4. **DB under production row counts** — all query plans here are small-dataset plans.

These become re-runnable once staging/production access exists; the commands are recorded in
§1–2 for reproduction.
