# Hopper — Actionable Tasks & Engineering Gap Register (TASKS_AND_GAPS.md)

---

## 1. Task Prioritization Matrix

This document tracks all actionable remaining engineering tasks and operational gaps. Never mark a task complete without concrete test or deployment evidence.

> The December 2026 audit programme (`docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md`) is the detailed source for prioritisation. Tasks `TASK-301`…`TASK-306` below are the release gates derived from it.

| Task ID | Priority | Subsystem | Title | Status | Dependencies |
|---|:---:|---|---|:---:|---|
| **TASK-001** | **P0** | Legal / Repo | Commit Apache-2.0 `LICENSE` File Text | **DONE** | None |
| **TASK-002** | **P0** | Database | Provision Production Supabase Cloud & Run Migrations | **BLOCKED** | SaaS Account |
| **TASK-003** | **P0** | Ingress | Register Official GitHub App & Store Private Key | **BLOCKED** | GitHub Org |
| **TASK-004** | **P0** | Billing | Configure Production Stripe Products & Webhooks | **BLOCKED** | Stripe Account |
| **TASK-005** | **P0** | Hosting | Authenticate Vercel & Deploy Production Preview | **BLOCKED** | Vercel Auth |
| **TASK-101** | **P1** | Verification | Live End-to-End Diagnostic Run on Real GitHub PR | **BLOCKED** | TASK-003 |
| **TASK-102** | **P1** | Workers | Wire Worker Slack/Discord Dispatcher to Webhooks | **DONE** — `workflow-job.processor.ts` enqueues `process-slack-alert`; `slack-alert.processor.ts` dispatches real Slack & Discord payloads (`slack-alert.test.ts`, `workflow-processor.test.ts`) | None |
| **TASK-103** | **P1** | Operations | Validate Automated Daily Queue-Drain Cron on Vercel | **BLOCKED** | TASK-005 |
| **TASK-201** | **P2** | GitHub App | Automated Branching & Code Fix PR Creation | **PLANNED** | TASK-101 |
| **TASK-202** | **P2** | QA / CI | Incorporate Playwright E2E Suite into GitHub Actions CI | **DONE** (green run 47489981989) | None |
| **TASK-203** | **P2** | Database | Automated Signature Archival & Partitioning Policy | **PLANNED** | High Volume |
| **TASK-301** | **P1** | Operations | Backup Policy + One Recorded Restore Drill (RPO ≤ 24 h, RTO ≤ 1 h) | **PARTIALLY DONE** — local drill passed; production PITR blocked | TASK-005 |
| **TASK-302** | **P1** | Operations | Metrics, Tracing and Alerts for API, queue depth and diagnosis outcomes | **PARTIALLY DONE** — `/api/metrics` + structured logs; alert delivery blocked | TASK-005 |
| **TASK-303** | **P1** | Auth | Remove `localStorage` session token; cookie-only API auth | **DONE** — verified by `auth.test.ts`, `auth.spec.ts`, `github-auth-sync.test.ts` | None |
| **TASK-304** | **P2** | QA | Per-route Playwright coverage for authenticated routes | **DONE** — `route-coverage.spec.ts` populated/empty/error/sign-out, desktop + mobile | TASK-202 |
| **TASK-305** | **P2** | Accessibility | `@axe-core/playwright` + contrast checks on landing, login, overview and dialog | **DONE** — `a11y.spec.ts`; three label/name mismatches fixed | None |
| **TASK-306** | **P2** | Security | Report-only CSP, fix violations, then enforce | **DONE** — enforced CSP already present in `frontend/next.config.mjs` and API headers; stale audit finding corrected | TASK-005 |
| **TASK-307** | **P1** | Security / DB | Prove and document the API-vs-RLS tenant boundary | **DONE** — runtime-role cross-tenant tests + honest limitation in `SECURITY_OVERVIEW.md` §3 | None |
| **TASK-308** | **P1** | Operations | Production Supabase PITR + credential recovery drill | **BLOCKED** | TASK-002 |
| **TASK-309** | **P1** | Operations | Route `/api/metrics` alerts to a production channel | **BLOCKED** | TASK-005 |
| **TASK-310** | **P2** | Frontend | Adopt URL state for list filters/search/pagination | **DONE** — `useSearchParams` + `url-state.ts` wired into `OverviewPage`, `RepositoriesPage`, `RepositoryDetailPage`, `ActivityPage`, `DiagnosesPage` (`url-state.test.ts`, `url-state-and-motion.spec.ts`) | None |
| **TASK-311** | **P2** | AI | Build a sanitized evaluation dataset and measure root-cause/evidence accuracy | **READY** | Live provider key |

---

## 2. Priority 0 Tasks (Production Launch Blockers)

### TASK-001: Commit Apache-2.0 `LICENSE` File Text — DONE
- **Context:** `package.json` declares `"license": "Apache-2.0"`, but the standard Apache 2.0 license text file was missing from the repository root.
- **Status:** Completed — `LICENSE` now exists at the repository root with the Apache 2.0 text.
- **Verification:** `ls LICENSE` and `head -3 LICENSE` confirm the license text.

### TASK-002: Provision Production Supabase Cloud & Run Migrations
- **Context:** Production requires a dedicated Supabase PostgreSQL 16 project with the `pgvector` extension enabled.
- **Dependencies:** Supabase cloud account creation.
- **Acceptance Criteria:**
  - Supabase project created in appropriate region (e.g. AWS `us-east-1` or `ap-south-1`).
  - Pooled database URL (`DATABASE_URL`) and direct DDL URL (`DIRECT_URL`) configured in Vercel.
  - Migrations `0001` through `0021` applied cleanly via `npm run migrate`.
  - Row-Level Security policies active under non-superuser role `hopper_app`.
- **Verification:** Run `backend/tests/database.test.ts` against the live connection string.

### TASK-003: Register Official GitHub App & Store Private Key
- **Context:** Live webhook ingress and sticky PR comments require a registered GitHub App.
- **Dependencies:** GitHub organization administrative access.
- **Acceptance Criteria:**
  - GitHub App created with permissions:
    - Repository permissions: `Actions: Read-only`, `Pull requests: Read & write`, `Issues: Read & write`, `Metadata: Read-only`.
    - Event subscriptions: `Workflow job`, `Workflow run`.
  - Webhook URL configured to `https://app.hopper.dev/api/webhooks/github`.
  - `GITHUB_APP_ID`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET`, and `GITHUB_APP_PRIVATE_KEY` stored securely in Vercel environment variables.
- **Verification:** Successful verification of HMAC signature via `curl` test to live webhook endpoint.

### TASK-004: Configure Production Stripe Products & Webhooks
- **Context:** Monetization requires active price IDs for the $9/mo Pro Developer and $29/mo Small Team tiers.
- **Dependencies:** Stripe account verification.
- **Acceptance Criteria:**
  - Products created in Stripe Dashboard:
    - Pro Developer Plan: $9.00/month recurring -> `STRIPE_PRICE_ID_PRO_DEV_9`.
    - Small Team Plan: $29.00/month recurring -> `STRIPE_PRICE_ID_TEAM_29`.
  - Webhook endpoint registered: `https://app.hopper.dev/api/webhooks/stripe` listening for `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`.
  - `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` configured in Vercel.
- **Verification:** Trigger test webhook via Stripe CLI and confirm plan update in `organizations` table.

### TASK-005: Authenticate Vercel & Deploy Production Preview
- **Context:** Vercel deployment is staged in `vercel.json` but blocked on CLI authentication.
- **Dependencies:** Vercel team account access.
- **Acceptance Criteria:**
  - Execute `npx vercel login` and `npx vercel link`.
  - Build succeeds via `npx vercel build`.
  - Preview deployment deployed via `npx vercel deploy --prebuilt`.
  - Health check endpoint `https://<preview-domain>/api/health` returns `200 OK` with `status: "healthy"`.
- **Verification:** Curl `GET /api/health` and verify HTTP 200 response.

---

## 3. Priority 1 Tasks (Operational Hardening)

### TASK-101: Live End-to-End Diagnostic Run on Real GitHub PR
- **Context:** Validate the complete diagnostic lifecycle against a real GitHub Actions failure in an external repository.
- **Dependencies:** TASK-003, TASK-005.
- **Acceptance Criteria:**
  - Install Hopper GitHub App on a canary repository.
  - Trigger a failing Actions job (e.g. failing Jest assertion).
  - Verify webhook reception (<50ms), outbox enqueue, log streaming, secret scrubbing, and AI diagnosis.
  - Verify that a single sticky comment containing the diagnosis and fix appears on the pull request within 15 seconds.
- **Verification:** Visual confirmation on the GitHub PR page.

### TASK-102: Wire Worker Slack/Discord Dispatcher to Webhooks
- **Context:** `backend/src/workers/processors/slack-alert.processor.ts` exists, but needs end-to-end integration with the queue worker for Team tier organizations.
- **Dependencies:** None.
- **Acceptance Criteria:**
  - When a diagnosis completes for an organization with `slack_webhook_url` or `discord_webhook_url` set, enqueue a `slack_alert` job.
  - Processor dispatches formatted message with failure summary and PR link.
- **Verification:** Unit test asserting webhook payload dispatch when URLs are configured.

### TASK-301: Backup Policy + One Recorded Restore Drill — PARTIALLY DONE
- **Completed:** local disposable `pg_dump`/`pg_restore` drill on December 15, 2026: 202 ms dump, 531 ms restore, 594,328 bytes, 38 tables, 38 RLS-enabled, `pgvector` and `hopper_prune_extended_records` present. Recorded in `docs/operations/OPERATIONAL_RUNBOOK.md` §5.
- **Remaining:** production Supabase PITR, credential recovery, and RTO under production volume. Blocked on TASK-002.

### TASK-302: Metrics, Tracing and Alerts — PARTIALLY DONE
- **Completed:** protected `/api/metrics` (HTTP latency/status, DB health, queue/dead letters, AI gateway 24h, computed alerts, proposed SLOs), structured JSON request logs with request ids, `metrics-api.test.ts`.
- **Remaining:** alert delivery channel and production dashboards. Blocked on TASK-005.

### TASK-303: Cookie-Only API Auth — DONE
- **Completed:** OAuth callback JSON no longer returns a token; browser uses HttpOnly `hopper_session`; programmatic tokens are memory-only; Supabase session storage is tab-scoped; legacy `hopper_auth_token` is purged/ignored; sign-out clears query cache and selected workspace.
- **Verification:** `frontend/src/features/auth/auth.test.ts`, `frontend/e2e/auth.spec.ts`, `backend/tests/github-auth-sync.test.ts`.

### TASK-304: Per-Route Playwright Coverage — DONE
- **Completed:** `frontend/e2e/route-coverage.spec.ts` covers Activity, Repository Detail, Diagnoses, Investigations, Signature Detail, Trends, Integrations, Security, populated/empty/error states, and sign-out. Runs on desktop and mobile.

### TASK-305: Automated Accessibility — DONE
- **Completed:** `@axe-core/playwright` + `frontend/e2e/a11y.spec.ts` scan login, overview, and settings with WCAG 2.0/2.1/2.2 A/AA tags. Fixed sidebar logo, workspace selector, and command-palette accessible-name mismatches.

### TASK-306: CSP — DONE
- **Completed:** enforced CSP and security headers already exist in `frontend/next.config.mjs` and `backend/src/server/middleware/security.ts`; the audit's “no CSP” finding was stale and has been corrected.

### TASK-103: Validate Automated Daily Queue-Drain Cron on Vercel
- **Context:** On Vercel Hobby, cron jobs run once daily.
- **Dependencies:** TASK-005.
- **Acceptance Criteria:**
  - Verify that Vercel Cron triggers `GET /api/cron/queue-drain` daily.
  - Endpoint validates `Authorization: Bearer <CRON_SECRET>`.
  - Invokes `hopper_reap_expired_job_locks` and drains stale outbox items.
- **Verification:** Inspect Vercel Cron invocation logs.
