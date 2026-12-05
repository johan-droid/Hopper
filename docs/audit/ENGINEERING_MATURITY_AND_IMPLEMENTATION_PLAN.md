# Hopper — Engineering Maturity & Implementation Programme

> **Baseline:** `main` @ `a11d2b9` + audit commit.
> **Evidence sources:** `COMPLETE_APPLICATION_AUDIT.md`, `DATABASE_MATURITY_AUDIT.md`, `SECURITY_AUDIT.md`, `FRONTEND_UX_ACCESSIBILITY_AUDIT.md`, `../design/MOTION_*.md`, plus the executed gates listed in §4.

Levels: **M1 Initial · M2 Functional · M3 Controlled · M4 Production-ready · M5 Mature.**

No single average is computed. A weak security or data-integrity dimension must not be hidden by strong frontend scores.

---

## 1. Dimension assessment

| # | Dimension | Level | Evidence | Gap to next level |
|---|---|---|---|---|
| 1 | Product functionality | **M3** | Full failure→diagnosis→PR pipeline implemented; 15 app routes; onboarding | live GitHub App run, per-route behavioural tests |
| 2 | Architecture | **M3** | One Express API, one Next app, one Postgres queue, one AI gateway; no retired infra | production topology verification; observability |
| 3 | Backend reliability | **M3** | claim/lock/dead-letter/retry tested; health checks | chaos/failure-injection run, structured metrics |
| 4 | Database maturity | **M2→M3** | 16 migrations, CI migration job, full RLS coverage after 0016 | restore drill, query plans at scale, retention |
| 5 | Tenant isolation | **M3** | RLS on all tables, anon grants revoked, RBAC middleware, isolation tests | RLS tested under the real runtime role in app tests |
| 6 | Authentication | **M3** | JWT allowlist, HMAC OAuth state, HttpOnly cookie, dev-login blocked in prod | remove localStorage token; live OAuth verification |
| 7 | Application security | **M3** | HMAC webhooks, replay dedup, CORS allowlist, bounded bodies, headers | CSP, dependency upgrades, pen-test |
| 8 | AI reliability | **M3** | failover, circuit breakers, budgets, deterministic fallback labelled | live provider run; quality evaluation on real failures |
| 9 | Queue processing | **M3** | durable outbox, `SKIP LOCKED`, idempotency, dead letters, cron drain | cross-instance soak test; Vercel Queues transport verification |
| 10 | Frontend quality | **M3** | consistent tokens, shell, states, command palette | per-route tests; 12 routes unverified |
| 11 | Motion & interaction | **M3** | centralized system, primitives, reduced-motion contract, browser assertions | video evidence; remaining 🟡 surfaces |
| 12 | Accessibility | **M2** | semantics/focus/reduced motion correct on exercised paths | automated axe, contrast measurement, SR pass |
| 13 | Testing maturity | **M3** | 347 backend + 52 frontend + 55 e2e; adversarial + tenant tests | load/stress, DB RLS under runtime role, per-route e2e |
| 14 | Performance | **M2** | SVG charts, virtualisation dep present, bounded logs | measured p95, DB plans, bundle budget |
| 15 | Observability | **M1** | console logs + request id + `/api/health` | metrics, tracing, error aggregation, alerts |
| 16 | Deployment | **M2** | `vercel.json` matches code; env validation; CI build | preview + production verification |
| 17 | Backup & DR | **M1** | platform-provided only | backup policy, restore drill, RPO/RTO |
| 18 | Documentation | **M3** | authoritative set + this audit | keep README/current-state factual in CI |
| 19 | Developer experience | **M3** | one-command dev, doctor, migrate, simulate, lifecycle | seed data for all routes |
| 20 | First-user onboarding | **M3** | adaptive checklist + 5 tours + suppression | complete install-to-first-diagnosis journey |

## 2. Critical path

`P0-1 (done)` → `P1-1 restore drill` → `P1-2 observability` → `P1-3 live integration verification` → `P2-1 route coverage` → release.

---

## 3. Programme

### P0 — Critical (release blockers)

| ID | Domain | Finding / Evidence | Implementation | Acceptance | Tests | Risk | Status |
|---|---|---|---|---|---|---|---|
| **P0-1** | DB/Security | Anonymous PostgREST access to 6 infrastructure tables + `auth.uid() IS NULL` escape (SEC-001) | migration `0016`: revoke anon/authenticated grants + default privileges, enable RLS, `hopper_app` policies | `SET ROLE anon` denied on every public table; `hopper_app` unaffected | `rls-coverage.test.ts` + manual probes | Low | **DONE** |
| **P0-2** | Backend | Public AI-spending endpoint (SEC-002) | require auth, DB-backed rate limit, envelope errors | anonymous → 401 | `adhoc-auth.test.ts` | Low | **DONE** |

### P1 — Production reliability

| ID | Domain | Finding / Evidence | Implementation | Acceptance | Tests | Risk | Status |
|---|---|---|---|---|---|---|---|
| **P1-1** | DB/Ops | No restore drill, no retention policy (DB-001) | define RPO ≤ 24 h / RTO ≤ 1 h; schedule backups + PITR; add retention job for `ai_gateway_requests`, `github_integration_audit_events`, dead letters | documented drill executed once, timing recorded | restore checklist + retention unit test | Medium (ops) | Not started |
| **P1-2** | Ops | No metrics/tracing (observability M1) | emit request latency/error metrics, queue depth, diagnosis outcomes; alert on dead-letter growth and health degradation | dashboards live in preview; alert fires on synthetic failure | smoke script + alert test | Medium | Not started |
| **P1-3** | Integrations | GitHub App / Stripe / AI providers never run live in CI | staging app installation + Stripe test mode + one real provider call behind a flag | one end-to-end diagnosis from a real PR in staging | staging E2E runbook | High (credentials) | **BLOCKED** on accounts |
| **P1-4** | Auth | Session JWT duplicated in `localStorage` (SEC-004) | cookie-only API auth; keep token in memory only | OAuth round-trip, refresh, logout verified with no localStorage token | auth e2e + unit | Medium | Not started |
| **P1-5** | Security | Default `hopper_app` password in migration (SEC-003) | rotate out-of-band; document rotation in runbook | credential rotated in every environment | runbook check | Low | Not started |
| **P1-6** | Testing | App tests run as superuser, RLS untested in app context (BE-001) | run tenant-isolation suite as `hopper_app` with a tenant GUC/claims harness | cross-tenant attempts rejected by RLS, not only middleware | extended isolation suite | Medium | Not started |

### P2 — Product maturity

| ID | Domain | Finding / Evidence | Implementation | Acceptance | Tests | Risk | Status |
|---|---|---|---|---|---|---|---|
| **P2-1** | Frontend | Activity, investigations, trends, integrations, repository detail and security settings have no dedicated browser test (UX-01) | add Playwright smoke per route: load, empty, error, primary action, console clean | every route covered | new specs | Low | Not started |
| **P2-2** | A11Y | No automated WCAG scan (A11Y-01/02) | `@axe-core/playwright` on landing, login, overview, dialog; contrast assertions | 0 serious/critical violations | a11y spec in CI | Low | Not started |
| **P2-3** | Frontend | Only 2 viewport projects (A11Y-04) | add 1280×800 and 768×1024 projects | suite green on 4 viewports | — | Low | Not started |
| **P2-4** | Performance | No measured budgets (dimension 14) | Lighthouse CI budget + bundle size check + DB `EXPLAIN` capture for 5 hot queries | budgets enforced in CI | new CI job | Medium | Not started |
| **P2-5** | Security | No CSP (SEC-006) | report-only CSP → fix violations → enforce | CSP enforced, no console violations | preview run | Medium | Not started |
| **P2-6** | Dependencies | 2 moderate advisories (`minimatch` via `@vercel/queue`) | upgrade when upstream releases; monitor | `npm audit` clean at moderate | audit CI | Low | Not started |
| **P2-7** | DB | No `CHECK` on member role, no duplicate-member index (DB-002) | migration 0017 with constraints | invalid role rejected at DB level | migration test | Low | Not started |
| **P2-8** | Motion | 3 surfaces 🟡 (pricing reveal, overview chart, repository sort) | assert computed transitions/states | all surfaces ✅ | extend specs | Low | Not started |
| **P2-9** | Docs | README/current-state drift | automated check that test counts/commands match `package.json` | doc-check CI job | new script | Low | Partial (manual reconcile done) |

### P3 — Expansion

| ID | Domain | Idea | Prerequisite |
|---|---|---|---|
| P3-1 | Product | Automated fix pull requests | P1-3 live GitHub verification |
| P3-2 | Integrations | Additional CI providers (GitLab, CircleCI) | architecture decision + adapter layer |
| P3-3 | Collaboration | Slack/Discord interactive actions | P1-2 observability + webhook identity |
| P3-4 | Analytics | Failure signature trends and cost dashboards | retention + metrics |
| P3-5 | Enterprise | SSO/SAML, audit export, per-tenant keys | security review |

---

## 4. Verification executed for this programme

| Gate | Result |
|---|---|
| `npm run lint` | clean |
| `npm test` | 48 files / 347 tests passed |
| `npm run test:frontend` | 6 files / 52 tests passed |
| `npm run build` | backend `tsup` + Next.js 16.5, 20 routes, 0 errors |
| `npx playwright test` | 59 passed, 1 skipped, 0 failed (CI job green, run 47489981989) |
| `npm run migrate` | 16 migrations applied; second run idempotent |
| `npm run doctor` | 15 passed, 4 expected warnings |
| `npm audit --omit=dev --audit-level=high` | exit 0 (2 moderate) |
| RLS probes (`SET ROLE anon`) | denied (42501) on all probes after 0016 |

## 5. Release verdict

**Not production-ready.** P0 is closed. The remaining release gates are P1-1 (recovery), P1-2 (observability), P1-3 (live integrations), P1-4 (token storage) and P2-1/P2-2 (route and accessibility coverage). Until those land, Hopper is a well-tested M3 system, not an M4 service.
