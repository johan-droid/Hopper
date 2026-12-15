# Hopper — Engineering Maturity & Implementation Programme

> **Baseline:** `main` after the December 15, 2026 remediation pass.
> **Evidence sources:** `COMPLETE_APPLICATION_AUDIT.md`, `DATABASE_MATURITY_AUDIT.md`, `SECURITY_AUDIT.md`, `FRONTEND_UX_ACCESSIBILITY_AUDIT.md`, `../design/MOTION_*.md`, plus the executed gates listed in §4.

Levels: **M1 Initial · M2 Functional · M3 Controlled · M4 Production-ready · M5 Mature.**

No single average is computed. A weak security or data-integrity dimension must not be hidden by strong frontend scores.

---

## 1. Dimension assessment

| # | Dimension | Level | Evidence | Gap to next level |
|---|---|---|---|---|
| 1 | Product functionality | **M3** | Full failure→diagnosis→PR pipeline implemented; 15 app routes; onboarding; every route browser-covered | live GitHub App run |
| 2 | Architecture | **M3** | One Express API, one Next app, one Postgres queue, one AI gateway; no retired infra | production topology verification; tracing |
| 3 | Backend reliability | **M3** | claim/lock/dead-letter/retry tested; health + metrics | chaos/failure-injection run, alert delivery |
| 4 | Database maturity | **M3** | 21 migrations, 38 tables, 38 RLS-enabled, CI migration job, bounded retention, local restore drill | production PITR, query plans at scale |
| 5 | Tenant isolation | **M3** | RLS on all tables, anon grants revoked, RBAC middleware, runtime-role probes; API boundary documented | production-role verification under real pooler |
| 6 | Authentication | **M3→M4** | JWT allowlist, HMAC OAuth state, cookie-only browser flow, memory-only programmatic token, legacy purge, dev-login blocked in prod | live OAuth verification in staging |
| 7 | Application security | **M3** | HMAC webhooks, replay dedup, CORS allowlist, bounded bodies, enforced CSP, protected metrics | dependency upgrades, pen-test |
| 8 | AI reliability | **M3** | failover, circuit breakers, budgets, deterministic fallback labelled, production mock rejected | live provider run; quality evaluation on real failures |
| 9 | Queue processing | **M3** | durable outbox, `SKIP LOCKED`, idempotency, dead letters, cron drain, extended retention | cross-instance soak test; Vercel Queues transport verification |
| 10 | Frontend quality | **M3→M4** | consistent tokens, shell, states, command palette, route coverage, honest empty/error states | URL state for filters; visual review at more breakpoints |
| 11 | Motion & interaction | **M3** | centralized system, primitives, reduced-motion contract, browser assertions, dialog scroll lock | video evidence; remaining 🟡 surfaces |
| 12 | Accessibility | **M3** | semantics/focus/reduced motion + automated axe on login/overview/settings; three name mismatches fixed | contrast measurement, SR pass, more routes |
| 13 | Testing maturity | **M3→M4** | 385 backend + 62 frontend + 105 e2e; adversarial, tenant, route, axe, metrics tests | load/stress, live integration tests |
| 14 | Performance | **M2** | SVG charts, virtualisation dep present, bounded logs | measured p95, DB plans, bundle budget |
| 15 | Observability | **M2** | structured logs + request id + `/api/health` + protected `/api/metrics` with alerts/SLOs | tracing, error aggregation, alert delivery |
| 16 | Deployment | **M2** | `vercel.json` matches code; env validation; CI build | preview + production verification |
| 17 | Backup & DR | **M2** | local restore drill passed; retention bounded; production PITR unverified | production PITR + RTO under load |
| 18 | Documentation | **M3→M4** | authoritative set reconciled with code, tests, and operations | automated doc-drift check |
| 19 | Developer experience | **M3** | one-command dev, doctor, migrate, simulate, lifecycle | seed data for all routes |
| 20 | First-user onboarding | **M3** | adaptive checklist + 5 tours + suppression | complete install-to-first-diagnosis journey |

## 2. Critical path

`P0 (done)` → `P1-4 cookie auth (done)` → `P1-1 local restore (done) / production PITR (blocked)` → `P1-2 metrics (done) / alert delivery (blocked)` → `P1-3 live integration verification (blocked)` → staging release.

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
| **P1-1** | DB/Ops | No restore drill, no retention policy (DB-001) | define RPO ≤ 24 h / RTO ≤ 1 h; schedule backups + PITR; add retention job | local drill executed; `0017`/`0021` bounded retention | documented drill, timing recorded | restore checklist + retention test | Medium (ops) | **PARTIAL** — local drill passed; production PITR blocked |
| **P1-2** | Ops | No metrics/tracing (observability M1) | emit request latency/error metrics, queue depth, diagnosis outcomes; alert on dead-letter growth and health degradation | `/api/metrics` + structured logs + computed alerts | endpoint protected; alert delivery pending | `metrics-api.test.ts` | Medium | **PARTIAL** — delivery channel blocked |
| **P1-3** | Integrations | GitHub App / Stripe / AI providers never run live in CI | staging app installation + Stripe test mode + one real provider call behind a flag | one end-to-end diagnosis from a real PR in staging | staging E2E runbook | High (credentials) | **BLOCKED** on accounts |
| **P1-4** | Auth | Session JWT duplicated in `localStorage` (SEC-004) | cookie-only API auth; keep token in memory only | OAuth round-trip, refresh, logout verified with no localStorage token | auth e2e + unit | Medium | **DONE** |
| **P1-5** | Security | Default `hopper_app` password in migration (SEC-003) | rotate out-of-band; document rotation in runbook | credential rotated in every environment | runbook check | Low | **OPEN** — operational |
| **P1-6** | Testing | App tests run as superuser, RLS untested in app context (BE-001) | run tenant-isolation suite as `hopper_app` with a tenant GUC/claims harness | cross-tenant attempts rejected by RLS, not only middleware | extended isolation suite | Medium | **MITIGATED** — runtime-role probes + documented boundary |

### P2 — Product maturity

| ID | Domain | Finding / Evidence | Implementation | Acceptance | Tests | Risk | Status |
|---|---|---|---|---|---|---|---|
| **P2-1** | Frontend | Activity, investigations, trends, integrations, repository detail and security settings had no dedicated browser test (UX-01) | Playwright per route: load, empty, error, sign-out | every route covered | `route-coverage.spec.ts` | Low | **DONE** |
| **P2-2** | A11Y | No automated WCAG scan (A11Y-01/02) | `@axe-core/playwright` on login, overview, settings | 0 serious/critical violations | `a11y.spec.ts` | Low | **DONE** |
| **P2-3** | Frontend | Only 2 viewport projects (A11Y-04) | add 1280×800 and 768×1024 projects | suite green on 4 viewports | — | Low | **OPEN** |
| **P2-4** | Performance | No measured budgets (dimension 14) | Lighthouse CI budget + bundle size check + DB `EXPLAIN` capture for 5 hot queries | budgets enforced in CI | new CI job | Medium | **OPEN** |
| **P2-5** | Security | No CSP (SEC-006) | report-only CSP → fix violations → enforce | CSP enforced, no console violations | preview run | Medium | **DONE** — already enforced; stale finding corrected |
| **P2-6** | Dependencies | 2 moderate advisories (`minimatch` via `@vercel/queue`) | upgrade when upstream releases; monitor | `npm audit` clean at moderate | audit CI | Low | **OPEN** |
| **P2-7** | DB | No `CHECK` on member role, no duplicate-member index (DB-002) | migration with constraints | invalid role rejected at DB level | migration test | Low | **RESOLVED** — constraints already in `0004` |
| **P2-8** | Motion | 3 surfaces 🟡 (pricing reveal, overview chart, repository sort) | assert computed transitions/states | all surfaces ✅ | extend specs | Low | **PARTIAL** |
| **P2-9** | Docs | README/current-state drift | automated check that test counts/commands match `package.json` | doc-check CI job | new script | Low | **PARTIAL** — manual reconcile done |
| **P2-10** | Frontend | List filters/search/pagination are local state, not URL state | adopt `useSearchParams` for Activity/Diagnoses/Repositories/Trends | shareable/back-button-correct URLs | new specs | Low | **OPEN** |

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
| `npm test` | 54 files / 385 tests passed |
| `npm run test:frontend` | 7 files / 62 tests passed |
| `npm run build` | backend `tsup` + Next.js 16.5, 0 errors |
| `npx playwright test` | 105 passed, 1 skipped, 0 failed (desktop + mobile) |
| `npm run migrate` | 21 migrations applied; second run idempotent |
| `npm run doctor` | 15 passed, 4 expected warnings |
| `npm audit --omit=dev --audit-level=high` | exit 0 (2 moderate) |
| RLS probes (`SET ROLE anon`) | denied (42501) on all probes after 0016 |
| Runtime-role cross-tenant probes (`hopper_app` + JWT claim) | assigned cross-tenant rows blocked |
| Local restore drill | 202 ms dump, 531 ms restore, 38 tables, 38 RLS-enabled |
| axe scans | login, overview, settings — 0 serious/critical violations |

## 5. Release verdict

**READY FOR STAGING — not production-ready.** P0, P1-4, P2-1, P2-2, and P2-5 are closed. The remaining production gates are P1-3 (live integrations), production PITR (P1-1), alert delivery (P1-2), SEC-003 credential rotation, and measured performance budgets. Hopper is a well-tested M3 system with several M4 dimensions; it is not an M4 service until those gates close.
