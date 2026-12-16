# Hopper — Testing Strategy & Verification Architecture (TESTING.md)

---

## 1. Testing Philosophy & Verification Ladder

Hopper enforces an **evidence-based quality model**. No feature or bugfix is marked complete without passing the progressive verification ladder:

```mermaid
graph TD
    A[Code Changes] --> B[1. Static Analysis: npm run lint]
    B --> C[2. Backend Test Suite: npm test]
    C --> D[3. Frontend Test Suite: npm run test:frontend]
    D --> E[4. Production Build: npm run build]
    E --> F[5. SDLC Lifecycle Run: npm run lifecycle]
    F --> G[Verified Working State]
```

---

## 2. Test Execution Commands

Execute tests across the repository using these commands:

| Command | Subsystem | Description | Target / Suite Count |
|---|---|---|---|
| `npm test` | Backend | Runs all Vitest backend suites | 54 test files / 385 tests |
| `npm run test:frontend` | Frontend | Runs all Vitest frontend unit tests | 7 test files / 62 tests |
| `npm run test:local` | Local orchestrator | Process-supervision & readiness regression suite (`scripts/local/tests/test-orchestrator.mjs`) | 46 assertions |
| `npm run test:prod` | Production parity | Compiled `start-prod.mjs` lifecycle, real outbox job, `SIGINT` + `SIGTERM` drain, 0 orphans | End-to-end local |
| `npm run test:smoke` | Backend | Rapid smoke test for backend API | `tests/backend-smoke.test.ts` |
| `npm run test:e2e` (in `frontend/`) | Frontend | Playwright end-to-end browser tests | Browser user flows & visual regression |
| `npm --prefix backend run simulate -- -s <type>` | Engine | Offline synthetic diagnosis simulation | `-s jest`, `-s timeout`, `-s oom` |
| `npm run lifecycle` | Full Monorepo | 8-stage automated SDLC pipeline | Compilation, tests, bundling, simulation |

---

## 2.1 Validation Command Orchestration, Timeouts & Cancellation

Root validation commands are executed by `scripts/local/validate.mjs`, a
phase-aware supervised runner that replaces silent `&&` chains:

```bash
npm run lint           # Backend typecheck → Frontend typecheck (sequential, fail-fast)
npm run typecheck      # alias of npm run lint
npm run lint:parallel  # same phases with bounded concurrency 2 (opt-in)
npm run build          # Backend build → Frontend build
npm run verify         # full ladder: typecheck × 2 → tests × 2 → builds × 2
```

Behavior guarantees:

- **Phase observability:** each phase prints its label, start clock, live
  streamed child output (prefixed, e.g. `[backend-typecheck]`), and elapsed
  duration on completion. A phase still running after
  `HOPPER_VALIDATE_WARN_MS` (default 30s) emits periodic "still running"
  warnings instead of a silent spinner.
- **Bounded execution:** every phase has a hard timeout
  (`HOPPER_VALIDATE_TIMEOUT_MS`, default 300s). On expiry the runner sends
  SIGTERM to the phase's process tree, waits a bounded grace period, then
  SIGKILLs stragglers. Unrelated processes (IDEs, MCP servers, terminals) are
  never touched — only descendants of the spawned phase command.
- **Exit codes:** the original failing phase's exit code is propagated; a
  timeout exits with `124` (GNU `timeout` convention). A timeout is never
  reported as success. In sequential mode the runner is fail-fast: a failed
  backend phase stops the ladder and is never masked by a later success.
- **Parallel mode:** `--parallel` runs independent typechecks concurrently
  (bounded at 2 workers). Warm measurement: sequential 6.1s vs parallel 4.6s
  wall with comparable peak RSS; sequential remains the default to avoid
  memory pressure on constrained machines.

The same supervision primitives power `npm run dev`:

- `runStreaming()` in `scripts/local/process-manager.mjs` executes docker
  compose and database migrations with live prefixed output and hard timeouts
  (migrations: `TIMEOUTS.migrationTimeoutMs`).
- Worker startup is gated on a **real readiness contract**: the orchestrator
  waits (bounded by `TIMEOUTS.workerReadyMs`, 15s) for the worker's own
  `[Worker] Local durable queue worker started` output line. Timeout or crash
  before readiness fails startup and cleanly stops previously started
  components with a non-zero exit code.
- Components track lifecycle states (`starting → initializing → ready |
  degraded | failed → stopping → stopped`) recorded in
  `.runtime/local/session.json`.
- `npm run stop` is idempotent, terminates Hopper-owned process trees, and
  removes stale orchestrator locks left by SIGKILLed orchestrators.

The orchestrator regression suite (`npm run test:local`) covers: successful
and failing children, exit-code propagation, live streaming, large output with
a bounded tail, never-exiting children (timeout + tree kill), SIGTERM-ignoring
children (SIGKILL fallback), `AbortSignal` cancellation propagation, `SIGINT`
graceful shutdown during active `validate.mjs` runs, `waitForCondition` bounded
readiness timeouts, stale lock recovery, competing-orchestrator prevention,
worker readiness resolution/timeout, crash-before-ready rollback signalling,
and stale lock cleanup by `stop.mjs`. It runs in CI as part of the `quality-gate`
job.

---

## 3. Backend Test Architecture (`backend/tests/`)

Backend tests are implemented with **Vitest** in `backend/tests/`. All tests run in-process with minimal mocking to ensure genuine subsystem fidelity.

### 3.1 Suite Inventory & Categorization (54 Test Files / 385 Tests)

| Category | Test File | Test Count | Key Invariants Verified |
|---|---|:---:|---|
| **Core Parser** | `parser.test.ts`<br>`scrubber.test.ts`<br>`fingerprint.test.ts` | 12 | Bottom-up log slicing, AWS/GitHub secret redaction, UUID/hex token normalization |
| **Flakiness & Moat** | `flakiness.test.ts` | 5 | Bayesian scoring formula, same-SHA retry pass weighting, cross-PR spread |
| **Database & Migrations**| `database.test.ts`<br>`migrations.test.ts`<br>`workspace-repository.test.ts`<br>`repositories.test.ts` | 20 | Migration idempotency, connection pool health, CRUD operations, cascading deletes |
| **Queue & Outbox** | `queue.test.ts`<br>`task-lifecycle.test.ts`<br>`workflow-processor.test.ts` | 24 | PostgreSQL outbox enqueue, SKIP LOCKED claim, retry backoff, dead-letter transfer |
| **Security & Isolation**| `security-tenant-isolation.test.ts`<br>`phase14-adversarial.test.ts`<br>`auth-verification.test.ts`<br>`authorization-matrix.test.ts` | 58 | Cross-tenant RLS enforcement, JWT tampering rejection, expired tokens, RBAC roles |
| **GitHub Integration** | `webhook.test.ts`<br>`github-integration.test.ts`<br>`github-auth-sync.test.ts`<br>`github-rate-limiting.test.ts`<br>`pr-reporter.test.ts` | 39 | HMAC-SHA256 verification, replay dedup, token-bucket limits, sticky comment upsert |
| **AI Subsystem** | `ai.test.ts`<br>`ai-provider-reliability.test.ts`<br>`ai-budget-controller.test.ts`<br>`embeddings.test.ts` | 30 | Multi-provider fallback, Zod schema validation, $500 monthly budget cap, token counts |
| **Billing & Quota** | `stripe-billing.test.ts`<br>`quota-guard.test.ts` | 13 | Stripe webhook signature, checkout sessions, tier limit enforcement (30, 250, 1000) |
| **Workspace & Journey** | `workspace-api.test.ts`<br>`workspace-org-bridge.test.ts`<br>`user-journeys-e2e.test.ts`<br>`phase15-journeys-h-to-j.test.ts` | 16 | Multi-workspace invitations, user journeys from auth to diagnosis, bridge linking |
| **Smoke & Performance** | `backend-smoke.test.ts`<br>`performance-benchmark.test.ts`<br>`remediation-hardening.test.ts` | 10 | API boot health, sub-100ms endpoint response times, remediation regression guards |
| **Gap Closure & Lifecycle** | `ai-gateway.test.ts`<br>`auth-gaps.test.ts`<br>`cron-api.test.ts`<br>`ingestion-engine.test.ts`<br>`log-fetcher.test.ts`<br>`queue-consumer.test.ts`<br>`queue-job-store-postgres.test.ts`<br>`queue-lifecycle.test.ts`<br>`slack-alert.test.ts`<br>`user-profile-api.test.ts`<br>`worker-loop.test.ts`<br>`adhoc-auth.test.ts`<br>`billing-security.test.ts`<br>`onboarding-api.test.ts`<br>`rls-coverage.test.ts`<br>`metrics-api.test.ts`<br>`runtime-config.test.ts` | 128 | Multi-provider gateway routing, JWT/auth edge branches, cron drain auth, webhook ingestion validation, log tail extraction, outbox claim/defer/dead-letter, Slack alert dispatch, profile/workspace API, worker loop lifecycle, authenticated ad-hoc diagnosis, checkout hardening, onboarding state, RLS/grant coverage, protected metrics, production mock-AI rejection |

---

## 4. Frontend Test Architecture (`frontend/`)

### 4.1 Vitest Unit Tests (7 Test Files / 62 Tests)
Located alongside source files in `frontend/src/`:
- `src/lib/filters.test.ts` (10 tests): Validates search, category filters, and flakiness threshold sorting.
- `src/lib/format.test.ts` (8 tests): Validates relative timestamp formatting, duration strings, and badge color mappings.
- `src/api/schema.test.ts` (11 tests): Validates Zod schema parsers for incoming API payloads (`DiagnosticReport`, `FailureSignature`, `AdhocDiagnoseResponse`).
- `src/features/auth/auth.test.ts` (9 tests): Validates cookie-session hydration, memory-only programmatic tokens, legacy `localStorage` purge/ignore, and sign-out cache/workspace cleanup.
- `src/features/onboarding/lifecycle.test.ts` (9 tests): Validates onboarding suppression, expiry and checklist state.
- `src/features/overview/health.test.ts` (6 tests): Validates the Overview health verdict logic and metric parsing.

### 4.2 Playwright E2E Tests
Located in `frontend/e2e/` (desktop 1440×900 + mobile 390×844 projects, 106 scenarios: 105 passed / 1 desktop-only skip):
- `public-routes.spec.ts` — public routes and not-found.
- `auth.spec.ts` — login/signup entrance, OAuth error and code-exchange states, reduced motion, rejection of a URL-supplied `?token=`, and legacy-token purge/ignore.
- `marketing.spec.ts` — hero sequence, labelled illustrative demo, reveal, FAQ keyboard operation, mobile drawer, reduced motion.
- `app-shell.spec.ts` — authenticated navigation and route content with mocked cookie session.
- `route-coverage.spec.ts` — every authenticated route in populated, empty, error, and sign-out states.
- `a11y.spec.ts` — axe WCAG 2.0/2.1/2.2 A/AA scans on login, overview, and settings.
- `motion.spec.ts` — scroll lock, focus restore, sidebar duration, dropdowns, dialogs, palette, toasts.
- `onboarding.spec.ts` — welcome modal, spotlight tours, remeasurement, missing-target retry.
- `visual.spec.ts` — landing and route screenshot baselines. Host-independent: Inter / JetBrains Mono are
  self-hosted via `next/font/local` and each capture waits for `document.fonts.ready`. Regenerate with
  `npx playwright test --update-snapshots=all` (bare `--update-snapshots` is missing-only on Playwright 1.65).
- Run with:
  ```bash
  npm --prefix frontend run test:e2e
  ```

---

## 5. Synthetic CI Failure Simulation

Hopper includes a built-in simulation runner (`npm --prefix backend run simulate`) to test the complete diagnostic engine offline without triggering real GitHub Actions jobs:

```bash
# Simulate a Jest assertion failure
npm --prefix backend run simulate -- -s jest

# Simulate a Playwright test timeout
npm --prefix backend run simulate -- -s timeout

# Simulate a Node.js out-of-memory heap crash
npm --prefix backend run simulate -- -s oom
```

The simulation runner:
1. Generates synthetic 50MB+ simulated raw build logs.
2. Slices and sanitizes the log down to the failing execution window.
3. Generates the canonical failure signature hash.
4. Executes the diagnostic engine (mock or live provider).
5. Outputs the structured diagnosis and sticky PR comment preview to the console.

---

## 6. End-to-End SDLC Lifecycle Runner

Hopper features an automated 8-stage project verification runner:

```bash
npm run lifecycle
```

The lifecycle runner validates:
1. **System Doctor & Preflight:** Checks Node version, environment variables, and Docker status.
2. **SDLC Specification Verification:** Validates architecture contracts and component baselines.
3. **Database Migration & DDL Check:** Verifies all 21 migrations apply cleanly.
4. **Static Quality & Secret Audit:** Runs strict TypeScript compilation (`tsc --noEmit`).
5. **Automated Test Suite:** Executes backend and frontend Vitest suites.
6. **Production Compilation:** Builds production bundles for backend (`tsup`).
7. **Synthetic CI Failure Simulation:** Executes an end-to-end diagnosis simulation.
8. **Containerization Check:** Verifies Docker Compose configuration and health checks.
