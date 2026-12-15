# Hopper — Complete Application Audit

> **Baseline:** `main` after the December 15, 2026 remediation pass (cookie-only auth, metrics, retention, route/a11y coverage, restore drill).
> **Method:** source inspection of the real files, script execution, migration application against PostgreSQL 16, and Playwright against the production build.
> **Companion documents:** `DATABASE_MATURITY_AUDIT.md`, `SECURITY_AUDIT.md`, `FRONTEND_UX_ACCESSIBILITY_AUDIT.md`, `ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md`, `../design/MOTION_IMPLEMENTATION_AUDIT.md`.

This audit separates **verified facts** (a command was run, a browser assertion passed) from **code-only claims** (the code exists, nothing exercised it) and **unverified assumptions** (production behaviour).

---

## 1. Repository inventory

| Area | Reality |
|---|---|
| Layout | npm workspaces: `backend`, `frontend` |
| Backend | Express 4, TypeScript, entry `backend/src/server/index.ts`, serverless entry `backend/api/index.ts` |
| Frontend | Next.js 16.5 App Router, React 19, Tailwind, TanStack Query v5, Zustand, `react-router-dom` via `src/lib/router-compat.tsx` |
| Database | PostgreSQL 16 + `pgvector`, 21 migrations, 38 tables, 130 indexes, 64 RLS policies |
| Queue | PostgreSQL outbox + `SKIP LOCKED`, optional Vercel Queues push, cron drain backstop |
| AI | Gateway over Groq / NVIDIA NIM / Anthropic / OpenAI + deterministic fallback |
| Billing | Stripe checkout + signed webhook |
| Auth | GitHub OAuth → HttpOnly `hopper_session` cookie (HMAC state); browser tokens memory-only; Supabase JWT accepted |
| Deploy | `vercel.json` services: backend container + frontend Next app; `/api/*` rewritten to backend |
| CI | `.github/workflows/ci.yml` (typecheck, tests, builds, e2e), `database-migrations.yml`, `security.yml` |
| Retired tech | No Redis, BullMQ, Cloudflare, Wrangler anywhere (doctor verifies) |

**No dead second frontend, no second motion system, no duplicate auth implementation.**

## 2. API inventory (36 routes)

Legend for **Access**: `Public` (no session), `Auth` (session required), `Auth+RBAC` (workspace role check), `Signature` (HMAC/signature), `Secret` (bearer secret).

| Method & path | Access | Notes | Tests |
|---|---|---|---|
| `GET /api/auth/github` | Public | OAuth start, signed state | `github-auth-sync.test.ts` |
| `GET /api/auth/github/callback` | Public | Code exchange, HttpOnly cookie, JSON response contains no token | same |
| `POST /api/auth/github/token` | Public | JSON exchange path | same |
| `POST /api/auth/logout` | Public | Clears cookie | same |
| `POST /api/auth/dev-login` | Public (non-prod only) | 403 in production | `auth-gaps.test.ts` |
| `GET /api/auth/me` | Auth | Session identity | `auth-verification.test.ts` |
| `POST /api/auth/sync` | Auth | GitHub resource sync | `github-auth-sync.test.ts` |
| `GET /api/user/profile` | Auth | Upserts profile | `user-profile-api.test.ts` |
| `PUT /api/user/profile` | Auth | Profile update | same |
| `PATCH /api/user/profile/workspace` | Auth | Active workspace | same |
| `GET /api/workspaces` | Auth | Owned/member workspaces only | `workspace-api.test.ts` |
| `POST /api/workspaces` | Auth | Create | same |
| `GET /api/workspaces/:id` | Auth | Membership scoped | same |
| `PATCH /api/workspaces/:id` | Auth+RBAC owner/admin | | `authorization-matrix.test.ts` |
| `DELETE /api/workspaces/:id` | Auth+RBAC owner | | same |
| `GET/POST /api/workspaces/:id/members` | Auth / owner-admin | | `workspace-api.test.ts` |
| `PATCH/DELETE /api/workspaces/:id/members/:userId` | Auth+RBAC owner/admin | | same |
| `GET /api/workspaces/:id/organizations` | Auth | Membership | same |
| `POST /api/workspaces/:id/organizations/link` | Auth+RBAC owner/admin | IDOR guard on existing link | same |
| `GET /api/workspaces/:id/repositories` | Auth | Membership | same |
| `GET /api/repositories` | Auth | Tenant scoped | `repositories.test.ts` |
| `POST /api/repositories/:repoId/link-workspace` | Auth | Ownership checked | same |
| `GET /api/repositories/:repoId/failures` | Auth | Tenant scoped | same |
| `GET /api/dashboard/:orgSlug` | Auth | Org membership | `backend-smoke.test.ts` |
| `GET /api/signatures/:id` | Auth | Workspace scoped | `phase15-journeys-h-to-j.test.ts` |
| `GET /api/diagnose/history` | Auth | Private workspaces need membership | `phase15…` |
| `POST /api/diagnose/adhoc` | **Auth (was public)** | AI spend; 15/min per user | `adhoc-auth.test.ts`, `phase15…` |
| `POST /api/billing/checkout` | Auth | Membership + redirect origin validation | `billing-security.test.ts` |
| `GET/PUT/POST /api/onboarding*` | Auth | Per-user, UTC suppression | `onboarding-api.test.ts` |
| `POST /api/webhooks/github` | Signature | HMAC over raw body, replay dedup, fail-closed | `webhook.test.ts` |
| `POST /api/webhooks/stripe` | Signature | Stripe verification | `stripe-billing.test.ts` |
| `POST /api/cron/queue-drain` | Secret | `CRON_SECRET` bearer | `cron-api.test.ts` |
| `GET /api/health` | Public | DB/queue/coordination health, 10 s cache | `backend-smoke.test.ts` |
| `GET /api/metrics` | Secret | `METRICS_TOKEN` or `CRON_SECRET`; HTTP/DB/queue/AI telemetry, alerts, SLOs | `metrics-api.test.ts` |

**Validation:** every body-using route validates required fields and returns `ApiError`; the ad-hoc route additionally bounds log size (500 KB). Zod schemas validate frontend responses at the boundary (`frontend/src/api/schema.ts`).

**Contract inconsistency:** webhook and cron routes return `{ error: string }` instead of the envelope. Accepted because GitHub/Stripe/Vercel consume them; noted as informational.

## 3. Public surface

| Route | Component | Data | States | Verified |
|---|---|---|---|---|
| `/` | `features/marketing/LandingPage.tsx` → `landing/*` | static content | static, no API | `marketing.spec.ts` |
| `/login` | `app/login/page.tsx` → `AuthScreen` | OAuth | idle/redirecting/exchanging/error | `auth.spec.ts` |
| `/signup` | `app/signup/page.tsx` → same | OAuth | same | `auth.spec.ts` |
| `/auth` | `app/auth/page.tsx` | OAuth callback helper | — | `public-routes.spec.ts` |
| `not-found` | `app/not-found.tsx` | — | — | `public-routes.spec.ts` |

Marketing claims that must stay true: 300 KB tail slicing, 50 ms webhook budget (< 50 ms is an architecture target, not a measured production number), SHA-256 fingerprints, 6-stage bounded diagnosis, sticky PR comment, secret scrubbing. The hero demonstration is explicitly labelled **illustrative** and the test asserts that label.

## 4. Authenticated routes

All are wrapped by `app/app/layout.tsx` → `RequireAuth` → `WorkspaceProvider` → `AppShell`.

| Route | Feature | API dependency | Loading/empty/error | Motion |
|---|---|---|---|---|
| `/app` | redirect to overview | — | — | — |
| `/app/overview` | `features/overview/OverviewPage` | dashboard, diagnosis history, repositories | shared `Skeleton`/`EmptyState`/`ErrorState` | ✅ page + chart + checklist |
| `/app/activity` | `features/activity/ActivityPage` | repositories, repo failures | shared | 🟡 list transitions |
| `/app/diagnoses` | `features/diagnoses/DiagnosesPage` | diagnosis history | shared | 🟡 |
| `/app/failures/[failureId]` | `features/failures/FailureDetailPage` | failure detail | shared | 🟡 |
| `/app/investigations` | `features/investigations/InvestigationPage` | signatures, ad-hoc diagnose | shared | 🟡 |
| `/app/investigations/[signatureId]` | signature detail | signature | shared | 🟡 |
| `/app/repositories` | `features/repositories/RepositoriesPage` | repositories | shared | 🟡 row/sort/sync |
| `/app/repositories/[repositoryId]` | repo detail | repo failures | shared | 🟡 |
| `/app/trends` | `features/trends/TrendsPage` | history, repositories | shared | 🟡 charts |
| `/app/integrations` | `features/integrations/IntegrationsPage` | health, session | shared | 🟡 |
| `/app/settings` | redirect to general | — | — | — |
| `/app/settings/general` | `features/settings/*` | profile, workspace | shared | 🟡 |
| `/app/settings/members` | members | workspace members | shared | 🟡 dialogs |
| `/app/settings/billing` | billing | checkout, usage | shared | 🟡 |
| `/app/settings/security` | security | Supabase session, sign-out | shared | 🟡 |

**Honest classification:** every authenticated route is now exercised by `route-coverage.spec.ts` in populated, empty, error, and sign-out states on desktop and mobile, in addition to the deeper journey specs. This proves rendering, data wiring, and state handling; it does not prove product completeness against a spec that does not exist in the repo.

## 5. Failure → fix pipeline

| Stage | Implementation | Verified |
|---|---|---|
| 1. Ingress | `routes/webhooks.ts` — raw-body HMAC, `x-github-delivery` dedup, fail-closed 503 | `webhook.test.ts` |
| 2. Persist | `queue/ci-queue.ts` → `hopper_job_queue` unique idempotency key | `queue.test.ts` |
| 3. Claim | `hopper_claim_jobs` `FOR UPDATE SKIP LOCKED` | `queue-job-store-postgres.test.ts` |
| 4. Fetch log | `lib/github/log-fetcher.ts` (retry, 404/410 handling) | `log-fetcher.test.ts` |
| 5. Slice/scrub | `lib/parser/log-slicer.ts` tail 300 KB, `secret-scrubber.ts` | `parser.test.ts`, `scrubber.test.ts` |
| 6. Fingerprint | `lib/parser/fingerprinter.ts` SHA-256 of normalised tokens | `fingerprint.test.ts` |
| 7. Flakiness | `lib/moat/flakiness-engine.ts` | `flakiness.test.ts` |
| 8. Diagnose | `lib/ai/diagnose.ts` + gateway + orchestrator | `ai.test.ts`, `ai-gateway.test.ts`, `ai-provider-reliability.test.ts` |
| 9. Persist report | `diagnostic-report.repository.ts` | `workflow-processor.test.ts` |
| 10. Publish | `lib/github/pr-reporter.ts` sticky comment upsert | `pr-reporter.test.ts` |
| 11. Failures | `hopper_job_dead_letters`, retry/backoff | `queue-lifecycle.test.ts`, `worker-loop.test.ts` |

**Gaps:** no live GitHub App run (needs production credentials); no real provider call in CI (mock/deterministic); PR comment idempotency is unit-tested, not proven against the live API.

## 6. AI gateway

- Provider order and failover: `lib/ai/gateway/`; circuit breakers persisted in `ai_circuit_breakers`.
- Deterministic fallback is labelled in the response (`telemetry.isFallback`), so a fallback diagnosis is not presented as a live model answer.
- Untrusted log content is wrapped in boundaries; output is Zod-validated; evidence is line-grounded.
- Budget: reservation ledger (`ai_cost_reservations`, `ai_budget_ledgers`), org settings.
- **Verified by tests:** timeout/429/500 provider errors, malformed JSON, empty output, all-providers-down fallback, quota exhaustion.
- **Not verified:** live provider quality/latency; prompt-injection resistance is tested with fixtures, not adversarially at scale.

## 7. First-user journey

| Step | State | Evidence |
|---|---|---|
| Land → understand | ✅ | marketing copy matches shipped capabilities |
| `/signup` → GitHub | ✅ | `auth.spec.ts`; live OAuth NOT VERIFIED (no app credentials) |
| Session init → shell | ✅ | cookie/localStorage session, skeleton, no blank screen |
| Workspace create/select | ✅ | `workspace-api.test.ts`, workspace selector |
| Install GitHub App | ⛔ BLOCKED | requires production GitHub App |
| Sync repositories | 🟡 | sync service tested; live installation not |
| First failure → diagnosis | 🟡 | pipeline tested with simulated events (`npm --prefix backend run simulate`) |
| Onboarding | ✅ | `onboarding.spec.ts`, `onboarding-api.test.ts` |

**Journey risk:** a brand-new user cannot reach their first real diagnosis until a GitHub App is installed. The UI explains this, but the E2E journey stops at the mocked installation boundary.

## 8. Findings register

| ID | Finding | Severity | Status | Doc |
|---|---|---|---|---|
| SEC-001 | Anonymous PostgREST access to 6 infrastructure tables + `auth.uid() IS NULL` escape | Critical | Fixed + regression test | SECURITY |
| SEC-002 | `/api/diagnose/adhoc` public, spends AI budget | High | Fixed + regression test | SECURITY |
| SEC-003 | Default `hopper_app` password in migration | Medium | Open (rotate) | SECURITY |
| SEC-004 | Session JWT duplicated in `localStorage` | Medium | **Fixed** — cookie-only, memory token, legacy purge | SECURITY |
| SEC-005 | `?token=` login injection branch | Medium | Fixed | SECURITY |
| SEC-006 | No CSP | Low | **Fixed** — enforced CSP in Next config and API headers | SECURITY |
| SEC-007 | Error envelope missing top-level `requestId` | Low | Fixed | SECURITY |
| SEC-009 | Production could run `AI_PROVIDER=mock` | High | **Fixed** — `validateRuntimeConfig` rejects it | SECURITY |
| SEC-010 | Metrics endpoint could leak operational data | Medium | **Fixed** — bearer `METRICS_TOKEN`/`CRON_SECRET` | SECURITY |
| DB-001 | No restore/backup drill, no retention for AI/audit tables | High (ops) | **Partially fixed** — local drill + `0017`/`0021`; production PITR blocked | DATABASE |
| DB-002 | No `CHECK` on member role; no duplicate-member partial index | Low | **Resolved** — constraints already present in `0004`; audit item was stale | DATABASE |
| BE-001 | Application tests connect as superuser, so they do not exercise RLS | Medium | Mitigated — runtime-role probes + documented API boundary | DATABASE |
| FE-001 | Authenticated routes lacked dedicated browser tests | Medium | **Fixed** — `route-coverage.spec.ts` + `a11y.spec.ts` | FRONTEND |
| FE-002 | No video capture; motion proof is computed-style + screenshots | Low | Accepted | MOTION |
| DOC-001 | README/`CURRENT_STATE` stale counts, “Next.js 14”, “no LICENSE” | Medium | Fixed | README, CURRENT_STATE |

## 9. Test inventory

| Layer | Count | Notes |
|---|---|---|
| Backend unit/integration | 54 files / 385 tests | includes adversarial, billing security, tenant isolation, queue lifecycle, AI reliability, metrics, runtime config |
| Frontend unit | 7 files / 62 tests | health verdicts, filters, schema, auth (cookie/memory/legacy purge), onboarding lifecycle |
| Playwright | 106 scenarios (105 passed, 1 desktop-only skip) | app shell, route coverage, axe, motion, onboarding, public routes, auth, marketing, visual baselines |
| Database | migration apply + `rls-coverage` + queue Postgres tests | real PostgreSQL service in CI; 21 migrations idempotent |
| Load/stress | none | `performance-benchmark.test.ts` is in-process only |
| Accessibility | axe WCAG 2.0/2.1/2.2 A/AA on login, overview, settings | `a11y.spec.ts`, desktop + mobile |

## 10. Deployment and operations

| Item | State |
|---|---|
| `vercel.json` | Two services, `/api/*` → backend container, `/auth` → backend, rest → frontend. The legacy `/login/callback` HTML token shim was removed (session fixation). |
| Env validation | `validateRuntimeConfig` throws in production on missing DB/webhook/private-key/JWT/CORS |
| Health | `/api/health` checks DB, coordination, queue; cached 10 s |
| Observability | structured JSON request logs with request id; protected `/api/metrics` (HTTP/DB/queue/AI/alerts/SLOs); no APM/tracing or alert delivery yet |
| Cron | `/api/cron/queue-drain` protected by `CRON_SECRET`; `vercel.json` declares no `crons` entry |
| Backup/restore | local `pg_dump`/`pg_restore` drill passed (202 ms / 531 ms, 38 tables, 38 RLS); production Supabase PITR **NOT VERIFIED** |
| Rollback | documented in `docs/deployment/VERCEL_ROLLBACK_RUNBOOK.md`; not executed |
| Verified environments | local only. Preview/production **NOT VERIFIED** |

## 11. What this programme changed

1. `0016` migration closing anonymous table access + RLS on infrastructure tables.
2. Ad-hoc diagnosis now authenticated, DB rate-limited, envelope-compliant.
3. Error envelope now exposes the request id.
4. Removed the `?token=` auth injection branch.
5. Regression tests: `rls-coverage.test.ts`, `adhoc-auth.test.ts`, plus updated migration and ad-hoc journey tests.
6. Marketing + auth motion implemented and browser-verified; motion docs written.
7. Documentation reconciled (README, CURRENT_STATE, KNOWN_ISSUES, TASKS_AND_GAPS, DATA_MODEL, TESTING, SECURITY_OVERVIEW, DESIGN_SYSTEM).
8. Cookie-only browser auth: OAuth callback JSON no longer returns a token; legacy `localStorage` JWT purged/ignored; sign-out clears query cache and workspace selection.
9. Production fail-closed AI config: `AI_PROVIDER=mock` rejected in production.
10. Protected `/api/metrics` with HTTP/DB/queue/AI telemetry, computed alerts, and proposed SLOs.
11. Migration `0021` extends bounded 90-day retention and indexes; wired into the cron drain.
12. Route-level Playwright coverage (`route-coverage.spec.ts`) and axe scans (`a11y.spec.ts`); three real accessible-name mismatches fixed.
13. Local backup/restore drill executed and recorded; operational runbook rewritten to the current architecture.

## 12. Release verdict

**READY FOR STAGING — not production-ready.** The application is a coherent M3 product with strong unit/integration/browser coverage, cookie-only auth, protected metrics, bounded retention, and a proven local restore procedure. It is not M4 because production deployment, live GitHub App/Stripe/provider runs, production Supabase PITR, and alert delivery remain unverified. Those are the remaining gates in `ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md`.
