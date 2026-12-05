# Hopper — Current Implementation Status & Verification Ledger (CURRENT_STATE.md)

> **Document Status:** Authoritative System Baseline  
> **Repository Branch:** `main`  
> **Last Verified:** December 5, 2026  
> **Auditor / Architect:** Principal Software Engineer & Repository Maintainer  

---

## 1. Executive Summary

Hopper is a fully functional, verified, and architecturally consolidated multi-tenant CI/CD failure diagnosis engine. The core application logic, database schemas, background workers, security verifiers, and user interfaces are completed, typechecked, and verified by automated test suites.

The local development environment is 100% self-contained (requiring only PostgreSQL 16 + pgvector via Docker). Application code and CI gates are complete. Production readiness is **not** established: deployment, live provider/integration runs, backup/restore and observability remain unverified. See `docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md`.

---

## 2. Capability Implementation Matrix

| Subsystem / Capability | Status | Implementation Evidence | Verification Method |
|---|:---:|---|---|
| **GitHub Webhook Ingress** | **WORKING** | `backend/src/server/routes/webhooks.ts` | Constant-time HMAC-SHA256 test in `webhook.test.ts` |
| **Durable Job Outbox** | **WORKING** | `backend/src/queue/job-store.ts` | PostgreSQL `SKIP LOCKED` test in `queue.test.ts` |
| **Log Slicing & Parsing** | **WORKING** | `backend/src/lib/parser/log-slicer.ts` | Tail 300KB window slicing tested in `parser.test.ts` |
| **Secret Redaction** | **WORKING** | `backend/src/lib/parser/secret-scrubber.ts` | AWS/GitHub token regex scrubbing in `scrubber.test.ts` |
| **Failure Fingerprinting** | **WORKING** | `backend/src/lib/parser/fingerprinter.ts` | Dynamic token normalization in `fingerprint.test.ts` |
| **Bayesian Flakiness Engine**| **WORKING** | `backend/src/lib/moat/flakiness-engine.ts` | 4-signal heuristic scoring in `flakiness.test.ts` |
| **Multi-Provider AI Gateway** | **WORKING** | `backend/src/lib/ai/gateway/` | Groq & NVIDIA NIM adapters tested in `ai-gateway.test.ts` |
| **Agent Orchestrator** | **WORKING** | `backend/src/lib/ai/gateway/orchestration/` | 6-stage bounded workflow tested in `ai-gateway.test.ts` |
| **Sticky PR Reporting** | **WORKING** | `backend/src/lib/github/pr-reporter.ts` | Comment upsert & gating tested in `pr-reporter.test.ts` |
| **Workspaces & RBAC** | **WORKING** | `backend/src/server/routes/workspaces.ts` | Multi-tenant tests in `workspace-api.test.ts` |
| **Row-Level Security (RLS)** | **WORKING** | `backend/supabase/migrations/0005`, `0011`, `0016` | Cross-tenant rejection in `security-tenant-isolation.test.ts`; RLS coverage + revoked `anon`/`authenticated` grants in `rls-coverage.test.ts` |
| **Serverless OAuth State** | **WORKING** | `backend/src/server/routes/auth.ts` | HMAC-signed state tested in `github-auth-sync.test.ts` |
| **Stripe Billing Lifecycle** | **WORKING** | `backend/src/server/routes/billing.ts` | Webhooks and checkout tested in `stripe-billing.test.ts` |
| **Cloudflare Worker (`cloudflare:node`)** | **WORKING** | `backend/src/worker.ts`, `wrangler.jsonc` | Verified in `wrangler dev` (`workerd`) runtime & `wrangler deploy --dry-run` |
| **Hyperdrive & Request-Scoped PG** | **WORKING (Local)** | `backend/src/db/client.ts` (`runWithDatabaseExecutor`) | Unit-tested in `cloudflare-worker-adapters.test.ts`; live Hyperdrive provisioning blocked on CF auth |
| **Vite React 19 SPA & Static Assets** | **WORKING** | `frontend/index.html`, `frontend/vite.config.ts`, `frontend/public/_headers` | `vite build`, `tsc --noEmit`, 52 Vitest unit tests, Playwright E2E |
| **Marketing Landing Page** | **WORKING** | `frontend/src/features/marketing/` (modular sections in `landing/`, shared dashboard palette) | Minimal editorial redesign (hairline rhythm, no card grids); SSR HTML verified via dev-server render |
| **Overview Dashboard (health-led)** | **WORKING** | `frontend/src/features/overview/OverviewPage.tsx`, `overview/health.ts`, `frontend/src/components/ui/Chart.tsx` | Graph-first redesign: health verdict + ring, area trend chart with 7/14/30-day window, stacked category band, repeat-signature meters; dependency-free SVG charts with sr-only data tables; verdict logic unit-tested in `health.test.ts`; tsc + vitest (43) + `next build` + Playwright app-shell/visual suites pass |
| **Login Page (GitHub OAuth)** | **WORKING** | `frontend/app/login/page.tsx` (Next-native) | "Sign in with GitHub" over `/api/auth/github`, code exchange, sanitized redirect; tsc + vitest pass |
| **HttpOnly Cookie Sessions** | **WORKING** | `backend/src/server/routes/auth.ts`, `frontend/src/features/auth/useSession.ts` | Eliminates tokens in URL; verified cookie extraction |
| **Adaptive Onboarding & Tours** | **WORKING** | `backend/src/server/routes/onboarding.ts`, `backend/supabase/migrations/0015_onboarding_guidance_state.sql`, `frontend/src/features/onboarding/` | Welcome modal, 5 spotlight tours, real-state checklist, contextual help, UTC suppression/expiry, RLS (`onboarding-api.test.ts`, `lifecycle.test.ts`, `onboarding.spec.ts`) |
| **Billing Checkout Hardening** | **WORKING** | `backend/src/server/routes/billing.ts` | Auth + org membership + redirect origin validation (`billing-security.test.ts`) |
| **Minimal OAuth Identity** | **WORKING** | `backend/src/lib/github/user-auth.ts` | Scoped strictly to `read:user,user:email`; tested in `github-auth-sync.test.ts` |
| **Single-Agent Governance** | **ENFORCED** | `AGENTS.md` | Single primary agent policy documented and enforced |
| **Live GitHub App Ingress** | **GATED** | `backend/src/lib/github/` | Requires production `GITHUB_APP_PRIVATE_KEY` |
| **Live Stripe Webhooks** | **GATED** | `backend/src/lib/billing/` | Requires production `STRIPE_WEBHOOK_SECRET` |
| **Live Supabase Auth** | **GATED** | `backend/src/server/middleware/auth.ts` | Requires production `SUPABASE_JWT_PUBLIC_KEY` |

---

## 3. Build & Test Verification Ledger

### 3.1 Static Analysis & Compilation
- **TypeScript Typecheck (`npm run lint`):**
  - Backend: `tsc --noEmit` -> **0 errors, 0 warnings**
  - Frontend: `tsc --noEmit` -> **0 errors, 0 warnings**

### 3.2 Production Compilation (`npm run build`)
- **Backend Build (`npm run build:backend`):**
  - Compiler: `tsup` (Node 20 ESM + DTS)
  - Output: `dist/index.js`, `dist/cli/hopper.js`, `dist/server/index.js`, `dist/workers/worker-entry.js`
  - Result: **Clean build, 0 errors**
- **Frontend Build (`npm run build:frontend`):**
  - Compiler: Vite 5 (`vite build`) emitting `frontend/dist` (`index.html`, `_headers`, hashed assets, self-hosted `.woff2` fonts)
  - Build Warnings: Rollup pure-annotation notes on Zod v4 internals only; 0 compilation errors

### 3.3 Automated Test Execution
- **Backend Test Suite (`npm test`):**
  - Test runner: Vitest v2.1.9
  - Result: **48 passed (48 test files)**
  - Test count: **347 passed (347 tests)**
  - Duration: ~24s
- **Frontend Test Suite (`npm run test:frontend`):**
  - Test runner: Vitest v2.1.9
  - Result: **6 passed (6 test files)**
  - Test count: **52 passed (52 tests)**
  - Duration: ~1.0s
- **End-to-End Suite (`npx playwright test`, `frontend/`):**
  - Runner: Playwright (desktop 1440×900 + mobile 390×844 projects, Vite production preview `npm run preview`)
  - Result: **59 passed, 1 skipped** (desktop-only skip) — public routes, auth (including the URL-token rejection guard), marketing motion, app shell, onboarding tours, motion suite, visual baselines
  - Baseline stability: Inter and JetBrains Mono are self-hosted via `@font-face` (`frontend/src/styles/globals.css`), preserving identical font metrics without host font dependencies.

### 3.3 Environment Preflight (`npm run doctor`)
- **Cloudflare Workers Runtime (`wrangler dev` + `wrangler deploy --dry-run`):** Verified local Express API (`/api/health`, `/api/webhooks/github` HMAC ingress, `404` JSON), Workers Static Assets (`/`, `/app/overview` SPA fallback, `_headers` security headers), and `/cdn-cgi/local/scheduled` Cron Trigger execution inside `workerd`. Live remote Cloudflare deploy & Hyperdrive provisioning remain **blocked on Cloudflare authentication**.

---

## 4. Production Release Blockers

The application code is complete and the local gates are green, but the system is **not production-ready**: deployment, live integrations, backup/restore and observability are unverified. The GitHub Actions end-to-end job previously failed on three stale visual baselines; the font-metric root cause is fixed and all five CI jobs (quality gate, Playwright, migration idempotency, Vercel config, security) are green on `main` @ `6c6db25` (run 47489981989). See `docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md`.

| Blocker ID | External Service | Required Configuration Keys | Impact if Unconfigured | Resolution |
|---|---|---|---|---|
| **BLOCKER-01** | **Supabase Cloud** | `VITE_SUPABASE_URL`<br>`VITE_SUPABASE_ANON_KEY`<br>`SUPABASE_JWT_SECRET` | External users cannot register via Supabase Auth | Create Supabase project; configure secrets in Vercel |
| **BLOCKER-02** | **GitHub App** | `GITHUB_APP_ID`<br>`GITHUB_APP_CLIENT_ID`<br>`GITHUB_APP_CLIENT_SECRET`<br>`GITHUB_APP_WEBHOOK_SECRET`<br>`GITHUB_APP_PRIVATE_KEY` | External repos cannot install Hopper; cannot receive live webhooks or post PR comments | Register GitHub App in GitHub Developer Settings; generate `.pem` private key |
| **BLOCKER-03** | **Stripe Billing** | `STRIPE_SECRET_KEY`<br>`STRIPE_WEBHOOK_SECRET`<br>`STRIPE_PRICE_ID_PRO_DEV_9`<br>`STRIPE_PRICE_ID_TEAM_29` | Users cannot checkout or upgrade to Pro ($9) or Team ($29) | Create Stripe account; create products; register webhook endpoint |
| **BLOCKER-04** | **Repository License** | `LICENSE` file present | — | **RESOLVED** — Apache-2.0 text committed |

---

## 5. Security Posture Assessment

- **Authentication:** Dual-mode auth supporting Hopper session JWTs (with cryptographic HMAC-signed serverless state) and Supabase JWTs. Strict algorithm allowlisting (HS256, RS256, ES256).
- **Tenant Isolation:** Enforced at the database engine level via PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) under the non-superuser `hopper_app` runtime role. Leaf tables (`failure_signatures`, `workflow_failures`, `diagnostic_reports`) include denormalized `workspace_id` for direct RLS enforcement. Migration `0016` revoked all `public`-schema grants from `anon`/`authenticated` and enabled RLS on the six infrastructure tables (queue, dead letters, webhook dedup, rate limits, processed events, diagnosis locks).
- **Log Data Scrubbing:** Regex-based scrubbing redacts AWS credentials, GitHub tokens, database URIs, and SSH keys before storage or LLM prompting.
- **Prompt Injection Hardening:** Log content is wrapped in `<UNTRUSTED_CI_LOG>` boundaries with strict non-instructional parsing directives.
- **Webhook Authenticity:** Constant-time HMAC comparison prevents timing attacks on GitHub and Stripe webhooks.
- **Legacy Artifact Guard:** Automated CI guards prevent the reintroduction of retired Cloudflare, Redis, or BullMQ configuration files.
