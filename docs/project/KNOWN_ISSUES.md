# Hopper — Known Issues & Technical Debt Register (KNOWN_ISSUES.md)

## ISSUE-046: Dashboard Cards Clipped on Mobile and Tablet

- **Status:** **RESOLVED** (2026-12-26).
- **Scope:** `frontend/src/components/ui/primitives.tsx` (`Card`, `MetricCard`) and shared grid/flex card wrappers.
- **Symptom:** At 390px `/app/overview` (`TopSignaturesCard`, width 414px, right 430 vs vw 390) and `/app/settings/general` (Profile card, width 400px, right 416) overflowed the viewport; at 768px `/app/repositories/repo-1` the Failure history card (width 556px, right 824 vs vw 768) pushed the table and filter bar off-screen.
- **Root cause:** Grid/flex card items lacked `min-w-0`, so intrinsic min-content widths from tables, filter rows, and forms expanded their grid tracks past the viewport.
- **Resolution:** The shared `Card` (all variants) and `MetricCard` now apply `min-w-0`; wide tables scroll inside the card via their existing `overflow-x-auto` wrappers. New `MotionStaggerItem` wrappers also carry `min-w-0`. Added a Playwright regression test in `dashboard-transformation-and-tour.spec.ts` checking `.surface` card bounds at 390px and 768px across Overview, Settings, Repository detail, and Trends.
- **Verification:** `npm run lint`; `npm test` (69 files / 546 tests); `npm run test:frontend` (17 files / 126 tests); `npm run build`; full Playwright desktop + mobile **204 passed / 6 skipped / 0 failed**; QA clipping audit returned empty lists for every checked route and viewport.

## ISSUE-045: Runtime Database Pool Could Select the Direct Admin URL

- **Status:** **RESOLVED** (2026-12-20).
- **Scope:** `backend/src/db/client.ts`, `backend/src/db/migrator.ts`, migration CLI, database regression tests, environment templates, Vercel environment register, and `smoke-test-prod.sh`.
- **Resolution:** Runtime connections now prefer pooled `DATABASE_URL` and fail closed in production if it is missing. Migrations and optional seed data use an independent short-lived pool that prefers `DIRECT_URL` and requires it in production. The CLI no longer checks database health through the runtime pool before starting a migration. Environment examples distinguish runtime credentials from migration/admin credentials and document the production encryption key, optional metrics token, AI overall deadline, and optional Next.js API origin.
- **Verification:** `npm run lint`; backend 66 files / 479 tests; frontend 13 files / 104 tests; `npm run build`; Playwright 172 passed / 4 skipped; `npm --prefix backend run lifecycle` 8/8; `bash -n smoke-test-prod.sh`; live production smoke via authenticated Vercel CLI mode passed 10 checks with 0 failures, and `/api/health` reported `healthy`. Authenticated metrics/diagnosis/logout checks were skipped because production secrets and a throwaway session cookie were unavailable; side-effecting cron calls were not run.

## ISSUE-044: Wave 4 Remaining Routes, Uploads, DB/Migrator, Observability & CLI Hardening

- **Status:** **RESOLVED** (2026-12-20).
- **Scope:** core domain/onboarding routes, feedback/security repositories and attachment validator, telemetry/metrics/alert dispatch, DB client/migrator/rotation script, CLI, migration `0030_global_budget_ledger_unique.sql`, `budget-controller.ts`, `embeddings.ts`, `failure-signature.repository.ts`, `intelligence.engine.ts`.
- **Resolution:**
  1. **Tenant isolation & validation:** replaced mixed `OR` ownership checks with `COALESCE(r.workspace_id, o.workspace_id) = $1` in repository and telemetry queries; added UUID validation to repository list/link/failures and failure detail routes; bounded signature hash input; scrubbed cached diagnosis fields and log snippets in repository/signature responses; onboarding now requires verified membership even for public workspaces.
  2. **Uploads & search:** attachment validation requires extension/MIME/magic-byte agreement and still rejects SVG/HTML/JS, traversal, and oversized files; admin feedback/security `ILIKE` searches escape `%`, `_`, and `\` with an explicit escape clause.
  3. **Observability & CLI:** telemetry recorder enforces an event-name/category allowlist with bounded status/request/duration and 50-key payload cap; alert dispatch validates webhook SSRF by default (no test-mode bypass) and scrubs persisted errors; metrics errors are scrubbed; CLI/lifecycle errors scrub secrets, `serve` validates the port, and the runtime-role rotation script uses the parameterized helper instead of inline password SQL.
  4. **DB, migrations & carryovers:** production pool sets bounded `statement_timeout`/`query_timeout` and validates pool/connection numbers; migrator holds a session advisory lock on one connection and wraps each migration in a transaction (except `CREATE INDEX CONCURRENTLY`); migration `0030` adds unique partial indexes for global and organization active budget periods, and the controller inserts with `ON CONFLICT DO NOTHING` plus row-locked retry; deterministic fallback embeddings are marked, excluded from pgvector writes, and refused by similarity search.
- **Verification:** `npm run lint` clean; `npm test` 66 files / 476 tests passed; `npm run test:frontend` 9 files / 75 tests passed; `npm run build` clean; `npm --prefix backend run lifecycle` 8/8 passed; includes new `wave4-hardening.test.ts`.

---

## ISSUE-043: Wave 3 Parser, AI Gateway, Cache Isolation & Contract Hardening

- **Status:** **RESOLVED** (2026-12-20).
- **Scope:** `lib/parser/*`, `lib/ai/diagnosis/*`, `lib/ai/gateway/*`, `lib/ai/embeddings.ts`, `engine/intelligence/intelligence.engine.ts`, `db/repositories/diagnostic-report.repository.ts`, `server/routes/diagnose.ts`, frontend diagnosis schema/page.
- **Resolution:**
  1. **Secret scrubbing & parser bounds:** added API-key header and service-role key patterns, bounded private-key block scans, and bounded raw log/context size before ANSI and secret regex work.
  2. **Tenant-scoped cache:** `resolveDiagnosisCache` requires a repository/tenant `scopeKey`; cross-scope candidates are rejected, `intelligence.engine.ts` passes `repoId`, and cache freshness uses the pre-increment `last_seen_at`. Report listing uses `COALESCE(r.workspace_id, o.workspace_id)`.
  3. **Gateway resilience:** one overall request deadline spans retries and failover; prompts are fully scrubbed; embeddings have a timeout, vector validation, and sanitized errors; tools reject oversized arguments and check workflow abort.
  4. **Honest fallback & ad-hoc contract:** deterministic diagnoses always report `isFallback: true` with a fallback reason; `POST /api/diagnose/adhoc` resolves tenant org for budget scoping and returns `requestId`, `source`, `rootCause`, `confidence`, `evidence`, and `suggestedFix` while keeping the existing fields; the UI treats deterministic providers as fallback.
- **Verification:** `npm run lint` clean; `npm test` 65 files / 470 tests passed; `npm run test:frontend` 9 files / 75 tests passed; `npm run build` clean; `npm --prefix backend run lifecycle` 8/8 passed, including new `wave3-hardening.test.ts`.

---

## ISSUE-041: Wave 2 Queue, Ownership & GitHub Integration Hardening

- **Status:** **RESOLVED** (2026-12-20).
- **Scope:** `workspace.repository.ts`, `routes/workspaces.ts`, `queue/job-store.ts`, `queue/consumer.ts`, `lib/github/api-client.ts`, `lib/github/sync-service.ts`, migration `0029_queue_lease_and_webhook_budget_hardening.sql`.
- **Resolution:**
  1. **Atomic last-owner invariant:** owner demotion/removal runs in one transaction under a per-workspace advisory lock; when the explicit owner is demoted or removed, ownership transfers to a remaining owner, and concurrent demotion/removal of the last two owners returns `200` + `409` with one owner retained.
  2. **Queue leases:** workers renew the processing lease while a job is in flight, `complete`/`fail` are fenced by `locked_by`, retry backoff adds bounded jitter, and reaped locks at max attempts are inserted into `hopper_job_dead_letters` (migration `0029`).
  3. **Webhook delivery leases:** expired or retryable rows at the attempt budget now transition to `dead_lettered` instead of being re-claimed beyond budget (migration `0029`).
  4. **GitHub installation tokens:** a `401` triggers one forced token refresh and replay; a second `401` fails fast.
  5. **Tenant isolation on sync:** organization/repository upserts keep the first linked workspace (`COALESCE(existing, incoming)`) and sync assigns repositories to the owning organization's workspace, so one tenant's sync cannot reassign another tenant's GitHub resources.
- **Verification:** `npm --prefix backend run lint`, `npm run build`, `npm run test:frontend` (9 files / 75 tests), full backend suite 64 files / 459 tests (0 failures/skips/unhandled), including `workspace-owner-invariant.test.ts`, `queue.test.ts`, `queue-job-store-postgres.test.ts`, `webhook-delivery-state.test.ts`, and `github-integration.test.ts`.

---

## ISSUE-038: Flakiness Recency Is Limited by Aggregate Persistence

- **Status:** Resolved with a documented data limitation (2026-12-17).
- **Scope:** Batch 1 core diagnosis pipeline.
- **Limitation:** `failure_signatures` stores aggregate occurrence counters and `first_seen_at`/`last_seen_at`, not timestamps for each pass/fail observation. `workflow_failures` records `failed_at` for failure occurrences, but retry-pass success events are enqueued/processed without a persisted per-occurrence pass timestamp (no observation history table/column). The flakiness engine accepts timestamped observations and applies a deterministic 30-day cutoff; without them it returns `insufficient_history`/`insufficient_data` rather than treating all aggregate counts as recent. Full 30-day alternating pass/fail flakiness classification requires a dedicated future migration (`0029_*`) recording timestamped pass and fail observations.
- **Verification:** `npm --prefix backend run lint`, `npm --prefix backend run build`, and Batch 1 parser/AI/engine suites pass (37 tests, 0 skipped).

---

## ISSUE-039: Batch 2 CI Pipeline Hardening Gaps

- **Status:** **RESOLVED** (2026-12-17).
- **Scope:** Batch 2 queue, GitHub rate limiting/redirects, log fetching, PR reporting, and alert dispatch paths.
- **Resolution:**
  1. **Rate limiter:** atomic single-statement PostgreSQL admission/decrement; monotonic real-response reset ownership; successful response clears consecutive throttle streak; retry-after parsing supports seconds and HTTP-date / `x-ratelimit-reset`.
  2. **Queue & webhook delivery:** `X-GitHub-Delivery` is required and validated; `PermanentJobError`/Zod poison payloads/non-retryable 4xx are dead-lettered on first attempt, while `TransientRetryableError` preserves `retryAfterSeconds`; degraded Slack/Discord delivery returns `{status:'failed', warning}` surfaced as `deliveryWarning` instead of crashing the queue.
  3. **GitHub redirects & SSRF:** every redirect hop is SSRF-validated under one shared per-attempt deadline; cross-origin hops strip `Authorization`, `Cookie`, and `Proxy-Authorization`; alert/webhook fetchers set `redirect: 'error'`.
  4. **Log fetching:** bounded head+tail stream capture (O(1) memory ceiling); HTTP 410 maps to permanent failure, 202/retryable responses to transient retry.
  5. **PR reporting:** untrusted content escaped, run/dashboard URLs allowlisted, output bounded to 60,000 chars, and grounding verification status displayed.
- **Known schema limitation:** persists in ISSUE-038 — `workflow_failures.failed_at` exists for failures, but there is no persisted per-occurrence pass timestamp table/column; full timestamped pass/fail flakiness history requires future migration `0029_*`.
- **Verification:** `npm --prefix backend run lint`, `npm --prefix backend run build`, and the Batch 1 + Batch 2 in-process Vitest set (19 files / 133 tests) pass with 0 failures and 0 unhandled errors; `github-integration.test.ts` and `diagnosis-benchmark.test.ts` were updated for the new Response/stream and timestamped-observation contracts.

---

## ISSUE-040: Batch 3 AI Gateway Hardening Gaps

- **Status:** **RESOLVED** (2026-12-17).
- **Scope:** `backend/src/lib/ai/gateway/**`, `backend/src/lib/ai/budget-controller.ts`, `backend/src/lib/ai/diagnosis/{provider-runner,prompt-builder}.ts`, `backend/src/lib/ai/diagnose.ts`.
- **Resolution:**
  1. **Budget integrity:** `AiBudgetController` owns durable row-locked ledger reservation/settlement with post-lock global idempotency replay validation and bounded `FOR UPDATE SKIP LOCKED` expiry reconciliation; `QuotaManager` is the sole gateway admission/settlement boundary and returns typed diagnostic codes (`budget_exceeded`, `ledger_unavailable`, `pricing_missing`, `idempotency_conflict`, `budget_rejected`). Confirmed-zero failures (`auth`, `invalid_request`, `not_found`, `model_not_found`, `permission_denied`, `rate_limit`, `overload`) release reservations via `markFailedZero`; timeout/ambiguous outcomes move to `usage_unknown`. Gateway reconciles reservations in `finally` on every exit path.
  2. **Provider/retry safety:** strict transient-only retries (`429`, `502`, `503`, `504`, network reset/timeout) with bounded exponential backoff/jitter and capped `Retry-After`; permanent `400`/`401`/`403`/`404`/`422` fail fast with zero retries. Adapters enforce combined per-attempt abort timeouts, bounded 2 MB response parsing, error-stream cancellation, and API-key/header/URI redaction in errors, health records, logs, and telemetry.
  3. **Resilience:** `CircuitBreaker` bounds concurrent half-open probes to one, safely hydrates stale/invalid DB state, and persists transitions best-effort to `ai_circuit_breakers`; `Bulkhead` rejects invalid limits and releases permits in `finally` on throw/abort.
  4. **Explicit fallback telemetry:** gateway and orchestrator results/telemetry always record `fallbackReason`, `attemptedProviders`, `failureCodes`, and per-attempt traces; deterministic fallback preserves failed-provider metadata and never masks a failure.
  5. **Orchestration & routing:** `OutputValidator` reuses Batch 1 `verifyDiagnosisGrounding`, prompt budgeting derives from `model-registry.ts` context/output limits, and orchestration/tool execution enforces hard workflow deadline, iteration, tool-call, model-call, and per-tool timeout bounds with sanitized errors.
- **Remaining documented limitation:** see LIMIT-009 (pre-registered unwired task taxonomy and inert `organizations.plan = 'free'` column).
- **Verification:** `npm --prefix backend run lint` (clean), `npm --prefix backend run build` (clean), 4 targeted AI suites (49 tests, 0 failures), full backend suite 63 files / 444 tests (0 failures, 0 skips, 0 unhandled errors), including `tests/ai-gateway-hardening.test.ts`.

---

## 1. Issue Tracking Matrix

| Issue ID | Severity | Subsystem | Title | Status | Resolution / Mitigation |
|---|:---:|---|---|:---:|---|
| **ISSUE-045** | HIGH | Database / Deployment | Runtime pool could use the direct admin URL when both URLs were configured | **RESOLVED** | Runtime selects pooled `DATABASE_URL`; migrations use separate `DIRECT_URL` pool; production runtime and migration paths fail closed when their respective URL is missing |
| **ISSUE-001** | HIGH | Database | Missing Row-Level Security (RLS) on core tables | **RESOLVED** | Migration `0005_rls_policies.sql` |
| **ISSUE-002** | MEDIUM | API Gateway | Inconsistent API Error Envelopes on Route Exceptions | **RESOLVED** | Standardized `ApiError` middleware |
| **ISSUE-003** | MEDIUM | API Gateway | Missing Standard HTTP Security Headers (Helmet, CSP) | **RESOLVED** | `securityHeadersMiddleware` |
| **ISSUE-004** | MEDIUM | API Gateway | Missing Workspaces & Profile REST Endpoints | **RESOLVED** | Added `/api/workspaces` & `/api/user` |
| **ISSUE-005** | LOW | Auth | Supabase JWT Validation Not Enforced on Local Ad-hoc | **RESOLVED** | `requireAuth` middleware added |
| **ISSUE-006** | HIGH | Local Dev | Detached Child Process Hierarchy Lingering After SIGTERM | **RESOLVED** | Process tree drain in `process-manager.mjs` |
| **ISSUE-007** | MEDIUM | Database | Migrator Crashed on Subdirectories in `supabase/migrations` | **RESOLVED** | Added `isFile()` filter in `migrator.ts` |
| **ISSUE-008** | MEDIUM | Frontend | TypeScript State Incompatibility (`simulatedPlan` vs `planTier`) | **RESOLVED** | Unified state in `useAppStore.ts` |
| **ISSUE-009** | HIGH | Auth | Serverless OAuth State Loss Across Function Instances | **RESOLVED** | Cryptographically signed HMAC state |
| **ISSUE-010** | MEDIUM | Database | Performance Overhead on Deep Leaf Table RLS Joins | **RESOLVED** | Denormalized `workspace_id` in Migration `0011` |
| **ISSUE-011** | HIGH | Architecture | Legacy Cloudflare, Redis & BullMQ Dependencies Lingering | **RESOLVED** | Fully removed; guarded by CI and Doctor |
| **ISSUE-012** | HIGH | Config | In-Memory Fallback Adapters Permitted in Production | **RESOLVED** | `validateRuntimeConfig()` fails closed |
| **ISSUE-013** | HIGH | Security | Session Token in URL Query & Over-Privileged OAuth Scopes | **RESOLVED** | HttpOnly cookie session + scoped `read:user,user:email`; every `?token=` handoff (client screens, global bootstrap, backend `/login/callback` HTML shim, `vercel.json` rewrite) removed and guarded by `auth.spec.ts` |
| **ISSUE-014** | MEDIUM | Frontend | Login Button Statically Prerendered Disabled During SSR | **RESOLVED** | Removed `status === 'loading'` check on login button |
| **ISSUE-015** | MEDIUM | Frontend | Landing Telemetry Fabricated/Wrong-Shaped When Backend Absent | **RESOLVED** | Real `/api/health` metric paths, no invented values |
| **ISSUE-016** | LOW | Security | Client-Supplied OAuth `redirect_uri` Passthrough | **RESOLVED** | `GET /api/auth/github` no longer accepts `redirect_uri` |
| **ISSUE-017** | LOW | Frontend | Missing Multi-Resolution Favicon & Squished Login Button | **RESOLVED** | Multi-resolution favicon + explicit `h-12` login button |
| **ISSUE-018** | MEDIUM | Frontend | Vercel Analytics Script Failure & Aggressive Viewport Prefetch | **RESOLVED** | Removed `<Analytics />`, `prefetch={false}` on links, health response cache |
| **ISSUE-019** | CRITICAL | Auth / Frontend | Post-Auth Stuck Loading Skeleton & OAuth/Session Waterfall | **RESOLVED** | Mounted `useSessionBootstrap` in `Providers`, aligned `/api/auth/me` schema, seeded RQ cache, batched GitHub sync |
| **ISSUE-020** | HIGH | Security / Billing | Unauthenticated `POST /api/billing/checkout` & Unvalidated Redirect URLs | **RESOLVED** | Added `requireAuth`, org/workspace membership check, Zod validation, and origin allowlist in `billing.ts` |
| **ISSUE-021** | CRITICAL | Database / Security | Anonymous PostgREST reach to infrastructure tables + `auth.uid() IS NULL` escape | **RESOLVED** | Migration `0016` revokes `anon`/`authenticated` grants and enables RLS; guarded by `rls-coverage.test.ts` |
| **ISSUE-022** | HIGH | API | Unauthenticated AI-spending `POST /api/diagnose/adhoc` | **RESOLVED** | `requireAuth` + shared DB rate limit; guarded by `adhoc-auth.test.ts` |
| **ISSUE-023** | MEDIUM | Auth | Session JWT duplicated in `localStorage` | **RESOLVED** | Cookie-only browser flow; OAuth callback JSON has no token; legacy key purged/ignored; sign-out clears query cache (`auth.test.ts`, `auth.spec.ts`, `github-auth-sync.test.ts`) |
| **ISSUE-024** | MEDIUM | Security | Default `hopper_app` password committed in migration `0008` | **ACTIVE** | SEC-003; rotate out-of-band, never edit applied migrations |
| **ISSUE-025** | LOW | Security | No Content-Security-Policy | **RESOLVED** | Enforced CSP in `frontend/next.config.mjs` and API security headers; stale audit finding corrected |
| **ISSUE-026** | MEDIUM | QA | Several authenticated routes (activity, investigations, trends, integrations, repo detail, security) lack dedicated browser tests | **RESOLVED** | `route-coverage.spec.ts` covers populated, empty, error, and sign-out states; `full-stack-flows.spec.ts` covers settings/free-product/members/failure/telemetry |
| **ISSUE-027** | MEDIUM | Accessibility | No automated axe/contrast scan in CI | **RESOLVED** | `@axe-core/playwright` + `a11y.spec.ts` scan login, overview, and settings on desktop/mobile; three label/name mismatches fixed |
| **ISSUE-028** | CRITICAL | Security / API | Fail-open `else { hasAccess = true; }` branches when `workspace_id` was `NULL` across `dashboard.ts`, `repositories.ts`, `signatures.ts`, and `billing.ts` | **RESOLVED** | Replaced with fail-closed `tenant-access.ts` checks (`canAccessOrganization`, `canAccessRepository`); billing removed; guarded by `security-tenant-isolation.test.ts` + `full-stack-integration.test.ts` |
| **ISSUE-029** | MEDIUM | API / Frontend | Disconnected `/app/failures/:id`, `GET /api/organizations`, signature hash routing (`22P02` UUID error), and read-only Settings/Members pages | **RESOLVED** | Added `failures.ts`, `organizations.ts`, `telemetry.ts`, hash lookup in `signatures.ts`, and wired all corresponding UI forms and modals |
| **ISSUE-034** | HIGH | Database / Seed | `seed.sql` still inserted dropped commercial quota columns after `0028` | **RESOLVED** | Removed `monthly_run_limit` / `runs_used_this_period` from seed; `free-product.test.ts` now scans `seed.sql`; verified against live PostgreSQL |
| **ISSUE-035** | HIGH | Security / Database | Production remote PostgreSQL could connect without TLS when `sslmode` was omitted | **RESOLVED** | `resolveDatabaseSslConfig` now requires TLS for all non-loopback hosts in production; loopback only for local production-parity runs; `db-tls.test.ts` cases 9/11 |
| **ISSUE-036** | LOW | Dependencies | Unused packages (`chalk`, `@vercel/node`, `@supabase/ssr`, `dompurify`, `@types/dompurify`) | **RESOLVED** | Removed after import/build usage audit; lockfile updated; lint/tests/build pass |
| **ISSUE-037** | HIGH | Frontend / Product Model | Public landing page still advertised paid tiers (Pro $9, Team $29, Compare plans) after billing removal | **RESOLVED** | Replaced tier grid with a single free-product panel, updated nav/footer/FAQ copy, extended `free-product.test.ts` copy guard, and refreshed landing visual snapshots |
| **ISSUE-039** | MEDIUM | CI Pipeline | Batch 2 regression hardening (rate limiter, redirect credentials/SSRF, log capture, PR escaping, permanent vs transient queue errors) | **RESOLVED** | Atomic limiter upsert, required delivery IDs, per-hop redirect validation + credential stripping, bounded head/tail log capture, escaped/bounded PR comments, permanent errors dead-lettered; see §ISSUE-039 |
| **ISSUE-040** | HIGH | AI Gateway | Batch 3 AI gateway hardening (quota ownership, concurrent ledger integrity, retry/secret safety, breaker/bulkhead, explicit fallback telemetry, orchestration bounds) | **RESOLVED** | Typed `QuotaManager` boundary + row-locked `AiBudgetController` + `finally` reconciliation; strict retry classification; abort/bounded response/redaction; bounded half-open probes + bulkhead `finally`; explicit fallback metadata; shared grounding + registry prompt budgets + hard orchestration bounds; see §ISSUE-040 |
| **ISSUE-041** | MEDIUM | Security / CI | Mock/dev credential literals in source, templates, workflows, and fixtures; stale landing Playwright snapshots failed CI E2E | **RESOLVED** | Replaced literals with explicit placeholders or runtime-constructed fixtures, centralized synthetic GitHub token helpers, synchronized dev JWT placeholder across CI/auth/tests, relaxed provider mock detection to reject `placeholder`, fixed secret-scanner undefined branch, and refreshed landing visual baselines. Verified lint, backend 63/444, frontend 9/75, build, Playwright 146 passed / 4 skipped, lifecycle 8/8, scanner + gitleaks clean |
| **ISSUE-042** | HIGH | Security / API | Wave 1 hardening: middleware ordering, session revocation, tenant IDOR/RBAC escalation, unlinked-org linking, raw-body webhook HMAC/replay | **RESOLVED** | UUID `sub` enforcement, fail-closed revocation, cookie-bound single-use OAuth state, cookie-only callback, production-retired public token login, membership-checked workspace switching, unlinked-org 403, optimistic org-link 409, RBAC role-escalation 403 + last-owner 409, raw-body HMAC-before-lease with replay dedup for ignored events, structured scrubbed errors; verified lint + backend 63 files / 448 tests |
| **ISSUE-043** | MEDIUM | Frontend / Tooling | Turbopack could not bind its PostCSS worker port in the managed build environment, and a running Next server could serve stale chunk IDs after `.next` changed | **RESOLVED** | Production builds use Webpack; Playwright always starts a fresh server. Verified root build and desktop/mobile E2E: 172 passed / 4 skipped / 0 failed |
| **LIMIT-009** | LOW | AI Gateway | Pre-registered non-diagnosis tasks and inert `organizations.plan` column | **ACTIVE** | `task-registry.ts` retains 8 pre-registered contract-taxonomy tasks not wired to services (`failure.diagnose` and `ai.repair_output` are wired); `organizations.plan` remains inert `'free'`. Quarantined with comments; wire or prune when consumers are added |
| **LIMIT-001** | LOW | Deployment | Vercel Hobby cron jitter and 15-minute minimum cadence | **ACTIVE** | `schedules.queue-drain` runs `POST /api/cron/queue-drain` every 15 minutes (`*/15 * * * *`); no live production invocation is verified without credentials |
| **LIMIT-002** | LOW | Queue | PostgreSQL Outbox Dead-Letter Inspection | **RESOLVED** | Dead-letter table `hopper_job_dead_letters` + retry/dead-letter transitions verified in `queue-lifecycle.test.ts` |
| **LIMIT-003** | LOW | Dev / CI | Local Offline Runs Rely on Mock AI by Default | **ACTIVE** | By design; live keys optional |
| **ISSUE-030** | MEDIUM | Dev Experience | Validation commands appeared "stuck": silent sequential `tsc` phases, `execSync` output buffering in `start.mjs`, and a fixed 1.2s worker sleep presented as readiness | **RESOLVED** | `scripts/local/validate.mjs` phase-aware runner (labels, start time, elapsed, fail-fast, exit-code propagation), streaming `runStreaming()` with per-command timeout (SIGTERM → grace → SIGKILL process tree), and real worker readiness via `readyPattern` output contract |
| **ISSUE-031** | MEDIUM | Frontend / Tooling | `next dev`/`next build` rewrite `tsconfig.json` to include `.next/dev/types/validator.ts`, whose unused imports trip `noUnusedLocals` and break every typecheck after any dev session | **RESOLVED** | Added `.next/dev/**/*.ts` to `tsconfig.json` `exclude` (exclude survives Next.js tsconfig rewrites; build-time `.next/types` kept) |
| **ISSUE-032** | LOW | Local Dev | Orchestrator test suite dead since Redis removal (`checkRedisHealth` import failed at module load) and `stop.mjs` left stale locks from SIGKILLed orchestrators | **RESOLVED** | Suite rebuilt (43 assertions incl. timeout/SIGKILL/cancellation/readiness/streaming regressions, run via `npm run test:local` and CI); `stop.mjs` now clears stale locks from dead owners |
| **ISSUE-033** | HIGH | Frontend / Theme | React #418 hydration mismatch on `/login` and `/signup` under a light OS appearance; landing ignored the stored theme | **RESOLVED** | Mount-gated `useResolvedTheme()`; shared `ThemeToggle` on auth and landing; `data-theme` on `.hop-landing`; light ambient/chart opacity tuned. Guarded by `public-routes.spec.ts` |
| **LIMIT-004** | LOW | Deployment Docs | `docs/deployment/` Describes Retired Vite/Serverless Setup | **ACTIVE** | Rewrite to multi-service `vercel.json` architecture pending |
| **LIMIT-005** | MEDIUM | Database / Ops | Production backup/PITR not verified; local restore drill and extended retention completed | **PARTIALLY RESOLVED** | `0017`/`0021` add bounded 90-day pruning; local `pg_dump`/`pg_restore` drill recorded in `docs/operations/OPERATIONAL_RUNBOOK.md` §5 (202 ms / 531 ms, 38 tables, 38 RLS). Production Supabase PITR/RTO remains blocked on credentials |
| **LIMIT-006** | MEDIUM | Security / Database | Pooled API queries do not set a JWT claim, so PostgreSQL RLS is not the API authorization boundary | **ACCEPTED RISK (documented)** | API routes enforce workspace membership; RLS blocks cross-tenant assigned rows when a claim is present. Do not claim kernel-level RLS for API queries. See `docs/security/SECURITY_OVERVIEW.md` §3 |
| **LIMIT-007** | LOW | Frontend | List filters/search/pagination are local state, not URL state | **RESOLVED** | `useSearchParams` + `url-state.ts` adopted across Overview, Activity, Diagnoses, Repositories, and RepositoryDetail |
| **LIMIT-008** | LOW | Operations | Metrics alerts have no delivery channel (email/Slack/PagerDuty) | **ACTIVE** | `/api/metrics` computes alerts; production alert routing is a P1 task |

---

## 2. Active Limitations & Architectural Constraints

### LIMIT-001: Vercel Hobby Cron Frequency Limited to Once Daily
- **Description:** On the Vercel Hobby plan, cron jobs are scheduled at most once per 24 hours (`cron: "0 0 * * *"` in `vercel.json`).
- **Impact:** If a queue consumer process crashes while holding a lease lock, the backstop drain (`/api/cron/queue-drain`) will only reap the expired lock during the daily run.
- **Mitigation:** Vercel Queues push delivery is the primary delivery mechanism; the cron drain is strictly an emergency backstop. On Vercel Pro, the cron frequency can be calibrated to every 10 minutes.

### LIMIT-002: Vercel Queues Has No Built-in Dead-Letter Queue
- **Description:** Vercel Queues does not natively provide a secondary DLQ topic for messages that exceed maximum delivery retries.
- **Impact:** Terminal failures could be silently lost if not explicitly intercepted.
- **Mitigation:** Hopper manages its own dead-letter ledger in PostgreSQL (`hopper_job_dead_letters`). When a job exhausts `max_attempts` (default 5), `hopper_fail_job` atomically transitions the row into `hopper_job_dead_letters` with full payload and error stack traces.

### LIMIT-003: Local Offline Runs Rely on Mock / Deterministic AI by Default
- **Description:** For out-of-the-box local developer convenience, `AI_PROVIDER` can run offline without external API keys.
- **Impact:** Diagnostic outputs from the ad-hoc API in local dev return deterministic heuristic diagnoses rather than live LLM completions unless `GROQ_API_KEY` or `NVIDIA_NIM_API_KEY` is provided.
- **Mitigation:** Developers can configure a free Groq API key (`GROQ_API_KEY`) or NVIDIA NIM key (`NVIDIA_NIM_API_KEY`) in `.env` to enable live multi-provider inference with automatic failover. Deterministic fallback ensures no breakage when offline.

### LIMIT-009: Pre-Registered Unwired Tasks & Inert Plan Column
- **Description:** `backend/src/lib/ai/gateway/task-registry.ts` pre-registers eight task contracts beyond `failure.diagnose` and `ai.repair_output` that have no runtime consumer yet; `organizations.plan` remains an inert `'free'` column retained by historical migrations.
- **Impact:** No behavioral risk today, but future readers could assume all registry tasks are reachable or that `organizations.plan` drives gating.
- **Mitigation:** Task registry documents the quarantine; wired paths are `failure.diagnose` and `ai.repair_output` only. Wire or prune tasks when their consumers land, and avoid adding new references to `organizations.plan`.

### LIMIT-004: Deployment Docs Describe Retired Vite/Serverless Setup
- **Description:** `docs/deployment/VERCEL_SETUP.md` and `docs/deployment/VERCEL_DEPLOYMENT_RUNBOOK.md` still document the retired single-project Vite SPA deployment (`outputDirectory: frontend/dist`, serverless `/api/index` rewrite, `queue/v2beta` triggers), while the current architecture is the root `vercel.json` multi-service routing (container backend + Next.js frontend).
- **Impact:** Following those guides would misconfigure a deployment; the authoritative config is the root `vercel.json` and `docs/architecture/SYSTEM_OVERVIEW.md`.
- **Mitigation:** Treat the deployment guides as historical until rewritten; `VERCEL_MIGRATION_EXECUTION.md` is an execution record and stays as-is.

### LIMIT-005: Production Backup/PITR Not Verified
- **Description:** A local disposable restore drill passed on December 15, 2026, and `0017`/`0021` provide bounded 90-day retention for telemetry, audit, AI gateway, GitHub audit, dead-letter, and stale rate-limit rows. Production Supabase PITR, credential recovery, and RTO under production volume are not verified.
- **Impact:** Production RPO/RTO remain unproven; storage growth is bounded but not contractually configured per tenant.
- **Mitigation:** Execute the production restore procedure in `docs/operations/OPERATIONAL_RUNBOOK.md` §5 when Supabase access exists; record actual RPO/RTO and integrity checks.

---

## 3. Resolved Issues & Post-Mortems

### ISSUE-009: Serverless OAuth State Loss Across Function Instances
- **Symptom:** During GitHub OAuth, `/api/auth/github` generated an in-memory random state GUID stored in a local `Set<string>`. On Vercel, the subsequent callback to `/api/auth/github/callback` frequently hit a different serverless instance, resulting in `401 Unauthorized` ("Invalid OAuth state").
- **Resolution:** Replaced in-memory cache with HMAC-signed stateless tokens (`generateSignedOAuthState()` and `verifySignedOAuthState()` in `backend/src/lib/github/user-auth.ts`). The token encodes a timestamp and is signed by `JWT_SECRET`.
- **Verification:** Verified by `backend/tests/github-auth-sync.test.ts`.

### ISSUE-010: Performance Overhead on Deep Leaf Table RLS Joins
- **Symptom:** Evaluating Row-Level Security policies on `diagnostic_reports`, `workflow_failures`, and `failure_signatures` required 3-table joins through `repositories` and `organizations` to verify workspace membership, causing high query latency during burst ingestion.
- **Resolution:** Authored migration `0011_denormalize_workspace_id_and_leaf_rls.sql`, adding `workspace_id` directly onto leaf tables and indexing it. Simplified RLS policies to evaluate directly against `workspace_id = current_setting('app.current_workspace_id', true)::uuid`.
- **Verification:** Verified by `backend/tests/security-tenant-isolation.test.ts`.

### ISSUE-011: Legacy Cloudflare, Redis & BullMQ Dependencies Lingering
- **Symptom:** Early prototypes relied on Cloudflare Workers, Redis, and BullMQ. Traces of these configurations created confusion about the system of record.
- **Resolution:** Completely purged `wrangler.toml`, Cloudflare deployment scripts, `ioredis`, and `bullmq`. Built PostgreSQL durable outbox (`0010_durable_queue_and_coordination.sql`). Added CI and `npm run doctor` guards preventing reintroduction.
- **Verification:** `npm run doctor` executes retired-artifact checks with 100% pass rate.

### ISSUE-013: Session Token Exfiltration in OAuth Callback Query Parameters & Excessive Identity Scopes
- **Symptom:** OAuth callback returned JWT sessions via URL query string `?token=...`, exposing tokens to browser history, proxy access logs, and referrer headers. User sign-in also requested `repo` and `read:org` scopes when only identity was needed.
- **Resolution:** Reduced OAuth scopes to minimal identity scopes (`read:user,user:email`). Removed `github_token` from serialized JWT session payloads. Implemented HttpOnly, Secure, SameSite=Lax cookie delivery (`hopper_session`) and clean 302 redirect to `/app/overview`.
- **Verification:** Verified by `backend/tests/github-auth-sync.test.ts` and automated end-to-end auth flows.

### ISSUE-014: Login Button Statically Prerendered Disabled During SSR
- **Symptom:** Next.js static prerendering of `/login` initialized `useSession` with `status: 'loading'`, resulting in HTML output with `<button disabled="">` and `cursor-not-allowed`, preventing immediate user interaction.
- **Resolution:** Removed `status === 'loading'` guard from the primary "Continue with GitHub" button in `LoginPage.tsx`, keeping it interactable immediately upon page view.
- **Verification:** Verified with production Next.js prerender build (`20/20` static pages).

### ISSUE-015: Landing Backend-State Section Read Wrong Metric Shape and Fabricated Values
- **Symptom:** `BackendStateVisualization` read `dependencies.queue.pending` although `/api/health` nests counts under `dependencies.queue.metrics` (`pending`, `processing`, `completed`, `failed`, `dead`), so the outbox pending count was always 0 regardless of real queue state. A hardcoded `?? 2.1` database-latency fallback and a `0 jobs` offline placeholder presented invented telemetry, and "System 100% Operational" overstated the health contract.
- **Resolution:** Metric paths corrected to `queue.metrics.*`; queue-derived node states (`outbox`, `claim`) render `unknown` until live metrics exist; offline/missing values render `Offline` / `—`; status copy now reads "All Systems Operational"; internal infra advice (`npm run infra:up`) removed from the public page.
- **Verification:** `npm run lint`, `npm test` (226/226), `npm run test:frontend` (34/34), `npm run build` — all passing.

### ISSUE-016: Client-Supplied OAuth `redirect_uri` Passthrough on the Authorization Entry Point
- **Symptom:** `GET /api/auth/github` forwarded any client-provided `redirect_uri` into the GitHub authorize URL, exposing a prefix-match open-redirect surface against the registered callback.
- **Resolution:** The query parameter is ignored; the authorization URL is always built from server-side configuration only. A duplicate `POST /api/auth/logout` route declaration left by an intermediate edit was also removed.
- **Verification:** `npm run lint` and `npm test` (226/226) after removal.

### ISSUE-017: Missing Multi-Resolution Favicon 404 & Squished Login Button Height
- **Symptom:** Browser navigation to `/login` triggered a 404 on `/favicon.ico` because only a legacy cyan SVG icon was present. Furthermore, the "Continue with GitHub" button on `LoginPage.tsx` inherited the button primitive's default `h-9` (36px) constraint, causing vertical padding conflicts.
- **Resolution:** Generated multi-resolution `favicon.ico` (16x16, 32x32, 48x48) in `frontend/public/` and `frontend/app/`. Configured Next.js metadata `layout.tsx` with dual SVG and ICO entries aligned with Hopper's crimson brand palette (`#f43f5e`). Updated `LoginPage.tsx` button to explicitly declare `h-12` (48px) with `px-4` and balanced `h-5 w-5` GitHub icon.
- **Verification:** Verified with `agent-browser` CDP automation (live click redirected to GitHub OAuth), `file` icon validation, `npm run test:frontend` (34/34), and `npm run build` (21/21 static pages).

### ISSUE-018: Vercel Analytics Script Failure & Aggressive Viewport Prefetch Saturation
- **Symptom:** Console reported `Loading failed for script https://hopper-rho.vercel.app/_vercel/insights/script.js` and `[Vercel Web Analytics] Failed to load script` because Web Analytics was not activated on the Vercel project. In parallel, Next.js `<Link>` components in the viewport automatically initiated 15+ concurrent prefetch requests for deep app routes (such as Monaco editor bundles), saturating network bandwidth and causing initial page sluggishness.
- **Resolution:** Removed `<Analytics />` from `Providers` and `AppRoot`. Defaulted `prefetch={false}` on `Link` and `NavLink` in `router-compat.tsx`. Added a 10-second server cache with HTTP edge caching (`s-maxage=10, stale-while-revalidate=30`) on `/api/health` to eliminate multi-query database latency on health polling.
- **Verification:** Verified with `npm run lint`, `npm test` (226/226), `npm run test:frontend` (34/34), and `npm run build` (21/21 static pages).

### ISSUE-019: Post-Auth Stuck Loading Skeleton & OAuth/Session Waterfall
- **Symptom:** After authenticating via GitHub OAuth, `/app/overview` remained stuck on the `RequireAuth` loading skeleton indefinitely and experienced slow post-auth loading.
- **Root Causes:**
  1. `frontend/app/providers.tsx` (Next.js App Router root) never mounted `useSessionBootstrap()` or `useThemeApplication()`, leaving `useSessionStore.status` permanently at `'loading'`.
  2. `GET /api/auth/me` returned `{ authenticated: true, ... }` without `success: true`, failing `api.getAuthMe()` Zod validation for HttpOnly cookie sessions (`hopper_session`).
  3. `LoginPage.tsx` navigated without updating `useSessionStore`, and `useSessionBootstrap()` raced with auth routes on single-use OAuth `code` params.
  4. `WorkspaceProvider` re-fetched `/api/workspaces` and `/api/user/profile` after `/api/auth/me` already returned them, and `GitHubSyncService.syncUserGitHubResources` fetched orgs/repos and executed repository DB upserts sequentially.
- **Resolution:** Mounted `useSessionBootstrap()` and `useThemeApplication()` in `frontend/app/providers.tsx`; aligned `/api/auth/me` and `api.getAuthMe()` schemas (and parallelized backend `/api/auth/me` queries); seeded React Query `workspaces` and `profile` caches during session bootstrap; resolved `WorkspaceProvider` workspace synchronously; added `completeTokenSession()` for `LoginPage.tsx`; skipped duplicate `code` exchange on auth routes; parallelized GitHub org/repo fetching and batched DB upserts in `GitHubSyncService`.
- **Verification:** Verified with `npm run lint`, `npm test` (34 files, 246/246), `npm run test:frontend` (4 files, 36/36), and `npm run build` (21/21 Next.js routes).

### ISSUE-030: Validation Commands Appeared Stuck Waiting for Background Work
- **Symptom:** `npm run lint`, builds, and `npm run dev` phases printed nothing for long stretches; the terminal looked frozen; worker readiness was claimed after a fixed 1.2s sleep regardless of actual state; a failed backend phase could be followed by a frontend phase with no phase attribution.
- **Root Causes (reproduced):**
  1. Root `lint`/`typecheck` chained two silent `tsc --noEmit` passes with no phase labels or elapsed time.
  2. `run()` in `scripts/local/start.mjs` used `execSync` with `stdio: 'pipe'`, buffering all child output (migrations, docker compose) until exit.
  3. Worker "readiness" was `await new Promise((r) => setTimeout(r, 1200))` — a fake contract.
  4. Next.js 16 rewrites `frontend/tsconfig.json` on every `next dev`/`next build` to include `.next/dev/types/**/*.ts`; the generated `validator.ts` contains unused imports that broke `tsc --noEmit` with exit 2 (also ISSUE-031).
- **Resolution:** New `scripts/local/validate.mjs` phase runner (explicit labels, start clock, elapsed, fail-fast, original exit codes, timeout exit 124); `runStreaming()` in `process-manager.mjs` (live prefixed output, bounded tail buffer, per-command timeout with SIGTERM → bounded grace → SIGKILL restricted to the child's process tree); worker readiness now gated on the worker's own `Local durable queue worker started` output line within `TIMEOUTS.workerReadyMs`; tsconfig dev-artifacts include removed.
- **Verification:** `npm run test:local` (36/36 incl. never-exiting child, SIGTERM-ignoring child, large output, readiness timeout, crash-before-ready); live `npm run dev` startup + Ctrl+C shutdown with exit 0 and zero orphan processes; lint sequential 6.1s vs opt-in parallel 4.6s wall (peak RSS ≈ 554 MB either way).

### ISSUE-031: `next dev` Artifacts Broke Subsequent Typechecks
- **Symptom:** Immediately after running the local dev environment, `npm --prefix frontend run lint` failed with `TS6133`/`TS6196` in `.next/dev/types/validator.ts`.
- **Resolution:** Added `.next/dev/**/*.ts` to `frontend/tsconfig.json` `exclude`. Next.js re-adds its include on every dev/build, but `exclude` takes precedence and survives the rewrite. Build-time typed routes via `.next/types/**/*.ts` are unaffected.
- **Verification:** `npm --prefix frontend run lint` passes both before and after a `next build` that re-adds the dev include.

### ISSUE-032: Orchestrator Test Suite Dead Since Redis Removal & Stale Lock Leak
- **Symptom:** `scripts/local/tests/test-orchestrator.mjs` imported the removed `checkRedisHealth` export, so the ESM module failed at load and no orchestrator regression tests could run. `stop.mjs` also left `orchestrator.lock` behind when the lock owner had been SIGKILLed (`releaseLock()` only removes its own lock).
- **Verification:** Suite rebuilt without Redis references and extended with bounded-execution, cancellation, and readiness regressions (`npm run test:local`, wired into CI `quality-gate`); `stop.mjs` now removes stale locks whose owner PID is dead. `npm run test:local` 43/43; stale lock cleanup covered by Test 17, `AbortSignal` cancellation by Test 18, `waitForCondition` timeout by Test 19, and `validate.mjs` `SIGINT` shutdown by Test 20.

### ISSUE-037: Landing Page Still Advertised Paid Tiers
- **Symptom:** After backend billing removal the public landing page still rendered Hobby/Pro/Team pricing (`$9`/`$29` per user/month), a "Compare plans" CTA, and FAQ copy about Team/Enterprise plans. Visual snapshot review caught it.
- **Resolution:** `pricing.tsx` now renders one free-product panel (`$0`, no checkout/payment), nav/footer links say "Free" instead of "Pricing", the secondary CTA is "Read the FAQ", FAQ copy no longer references Team/Enterprise plans, and `free-product.test.ts` rejects the removed pricing phrases.
- **Verification:** `marketing.spec.ts`, `visual.spec.ts` (landing snapshot updated intentionally), full Playwright suite 146 passed / 4 skipped.

### ISSUE-034: Seed Broke After Commercial Quota Column Removal
- **Symptom:** `backend/supabase/seed.sql` inserted `monthly_run_limit` and `runs_used_this_period`, which migration `0028` dropped. `migrate --seed` failed on PostgreSQL 16 with `column "monthly_run_limit" of relation "organizations" does not exist`.
- **Resolution:** Seed inserts now list only existing columns (`plan` retained as inert `'free'`). `free-product.test.ts` scans `seed.sql` for forbidden commercial terms.
- **Verification:** Seed applied with `ON_ERROR_STOP=1` against PostgreSQL 16 (exit 0); backend tests pass.

### ISSUE-035: Production Remote Database Could Fall Back to Plaintext TLS
- **Symptom:** A production `DATABASE_URL` without `sslmode` (or with `sslmode=disable`) for a non-loopback, non-managed host returned no TLS config, allowing an unencrypted connection.
- **Resolution:** Production rejects `disable`/`allow`/`prefer` for non-loopback hosts and requires verified TLS (`sslmode=require|verify-ca|verify-full` or a CA) for every remote host. Loopback remains allowed only for local production-parity tests.
- **Verification:** `backend/tests/db-tls.test.ts` (production plaintext refusal, lookalike host, local behaviour, real TLS handshake).

### ISSUE-033: Light-Theme Hydration Mismatch & Landing Theme Gap
- **Symptom:** Loading `/login` or `/signup` with a light OS appearance produced `Minified React error #418`; the toggle label and `data-theme` differed between server and client because `getSystemPrefersDark()` returns `true` during SSR and `false` in a light browser. The landing page also rendered without `data-theme`, so its existing dark-band tokens and `color-scheme` never followed the stored preference.
- **Resolution:** `useResolvedTheme()` returns the SSR-stable value until mount, then resolves the real preference — one fix covers `data-theme`, icons and labels in `AuthScreen`, `Topbar` and `SettingsPage`. The auth toggle was extracted into `marketing/ThemeToggle.tsx` and reused in the landing navigation; `LandingPage` sets `data-theme` from the resolved theme. Light console ambient layers and chart fill were softened through existing tokens.
- **Verification:** New `public-routes.spec.ts` cases assert a clean light-OS auth load and landing theme persistence/toggle, desktop and mobile; the full vault of 20 public-route tests passes. See `docs/design/HOPPER_DESIGN_SYSTEM.md` §11.
