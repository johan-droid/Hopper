# Hopper — M4 Production Assurance Report (`M4_PRODUCTION_ASSURANCE_REPORT.md`)

> **Programme:** M4 — Production Assurance, Security Closure & Enterprise Readiness
> **Baseline commit:** `a7cf5721913f1e6ef677bd9957d31ba9de7938ab` (working tree was clean at start)
> **Repository / branch:** `johan-droid/Hopper` · `main`
> **Policy:** staging verification only. **No production deployment performed or authorized.**
> **Status:** living document — updated per checkpoint.

---

## 3. Baseline Reconciliation (Checkpoint 1) — COMPLETE

Every prior finding was rechecked against the actual code at the baseline commit. Old statuses were
not preserved blindly. Classifications: **VERIFIED FIXED · OPEN · REGRESSED · BLOCKED · ACCEPTED RISK · SUPERSEDED**.

### 3.1 Gate evidence at baseline (re-executed for M4)

| Gate | Command | Result |
|---|---|---|
| Lint | `npm run lint` | **clean** (exit 0) |
| Backend tests | `npm test` | **54 files / 385 tests passed** |
| Frontend tests | `npm run test:frontend` | **7 files / 62 tests passed** |
| Build | `npm run build` | **backend tsup + Next.js 16 static export — OK** |
| Migrations | `npm run migrate` | **22 migrations applied; re-run idempotent** |
| Prod dependency audit | `npm audit --omit=dev --audit-level=high` | exit 0 — **2 moderate** remain (see SEC-008) |
| Secret scanning | `python3 scripts/ci/verify-no-committed-secrets.py` | **ZERO committed secrets** |
| Secret scanning | `gitleaks detect --source . --no-git --redact` | **no leaks found** |

### 3.2 Finding-by-finding recheck

| Finding | Prior status | M4 status | Evidence re-checked at baseline |
|---|---|---|---|
| **SEC-001** Anonymous PostgREST on 6 infra tables | Fixed | **VERIFIED FIXED** | `0016` revokes `anon`/`authenticated` grants + default privileges, enables RLS; `rls-coverage.test.ts` green in 385-run |
| **SEC-002** Unauthenticated AI-spending endpoint | Fixed | **VERIFIED FIXED** | `POST /api/diagnose/adhoc` carries `auth` middleware (`diagnose.ts:82`); `adhoc-auth.test.ts` green |
| **SEC-003** Committed `hopper_app` password in `0008` | Open | **REGRESSED-INVESTIGATED → REMEDIATION IMPLEMENTED (local) / BLOCKED (prod rotation)** — see §4 | Literal present in `0008`; **verified still ACTIVE in the local dev database** (login succeeded pre-fix); `0008`'s `ELSE` branch re-applied it on *every* migrate run, silently reverting rotation. Fixed by new `0022` + env-driven migrate runner + runbook; old credential now rejected (`28P01`) |
| **SEC-004** Session JWT in `localStorage` | Fixed | **VERIFIED FIXED** | No `hopper_auth_token` writes in `frontend/src` (grep); cookie-only flow; `auth.test.ts` (9) + `github-auth-sync.test.ts` green |
| **SEC-005** `?token=` login injection | Fixed | **VERIFIED FIXED** | No `token=` handling in `AuthScreen.tsx`; URL-token handoffs removed; `auth.spec.ts` guard present |
| **SEC-006** No CSP | Resolved | **VERIFIED FIXED** | Enforced CSP in `frontend/next.config.mjs` + `backend/src/server/middleware/security.ts`; production build green with headers |
| **SEC-007** Error contract / requestId | Fixed | **VERIFIED FIXED** | `error-handler.ts` emits top-level `requestId` (line 68) + nested copy; `ApiError` envelope used across routes |
| **SEC-008** Dependency advisories (2 moderate) | Open | **OPEN** (reconfirmed) | `npm audit --omit=dev`: 2 moderate — `minimatch` via `@vercel/queue` (ReDoS + escape mismatch). 0 high/critical in production deps. Dev-only advisories: `tar`, `tinypool`/`vitest` (see §6) |
| **SEC-009** `AI_PROVIDER=mock` in production | Fixed | **VERIFIED FIXED** | `app.ts:109-120` rejects `mock` in production; `runtime-config.test.ts` (4) green |
| **SEC-010** Unprotected `/api/metrics` | Fixed | **VERIFIED FIXED** | `metrics.ts` requires `METRICS_TOKEN`/`CRON_SECRET` (401 otherwise); `metrics-api.test.ts` green |
| **SEC-011** API authorization ≠ RLS boundary | Accepted risk | **ACCEPTED RISK** (unchanged) | Documented honestly in `docs/security/SECURITY_OVERVIEW.md` §3; runtime-role probes prove RLS behavior when claim present |
| **DB-001** Backup/recovery | Partial | **PARTIAL → BLOCKED (production PITR)** | Local `pg_dump`/`pg_restore` drill recorded in `OPERATIONAL_RUNBOOK.md` §5; production PITR unverified — no production database access (M4-07) |
| **DB-002** Member-role CHECK + duplicate index | Resolved | **VERIFIED FIXED** | Constraints in `0004`; migration suite green |
| **BE-001** App tests run as superuser | Mitigated | **MITIGATED** (strengthened in M4-01) | Runtime-role probes in `security-tenant-isolation.test.ts` §7 now provision an **ephemeral credential** — no committed secret; green in 385-run |
| **FE-001** No per-route browser tests | Fixed | **VERIFIED FIXED** (browser re-run: §17) | `route-coverage.spec.ts` covers populated/empty/error/sign-out |
| **FE-002** No video capture | Accepted limitation | **ACCEPTED RISK** (unchanged) | Motion proof = computed styles + screenshots; video capture not a release blocker |
| **UX-01** Missing route coverage | Fixed | **VERIFIED FIXED** | `route-coverage.spec.ts` + `app-shell.spec.ts` present |
| **A11Y-01** No automated scans | Automated scans implemented | **VERIFIED** (browser re-run: §17) | `@axe-core/playwright` in `a11y.spec.ts` |
| **OPS-001** No alert delivery | Open | **OPEN** (M4-08) | `/api/metrics` computes alerts; no delivery channel — `DISCORD_WEBHOOK_URL` empty locally |
| **FE-003** List filters not URL-backed | Open | **VERIFIED FIXED** (M4-10) | Reactive `useSearchParams` + `url-state.ts` wired into `RepositoriesPage`, `ActivityPage`, `DiagnosesPage`; verified by `url-state.test.ts` & `url-state-and-motion.spec.ts` |

### 3.3 New findings from reconciliation

| ID | Finding | Status |
|---|---|---|
| **M4-NEW-01** | Migration `0008`'s `ELSE` branch re-applied the committed default password on **every** migrate run (and `server/index.ts` runs migrations on boot), silently reverting any out-of-band rotation — a rotation performed today would have been undone by the next deploy. | **FIXED** by `0022` + migrate-runner re-provisioning (§4) |

### 3.4 Superseded notes

- The prior report's "SEC-006 CSP missing" style stale findings: none new this cycle.
- Prior claim "credential never used in an accessible environment": **superseded** — proven active locally (§4.4).

---

*(For current status and remaining release gates, see `docs/project/CURRENT_STATE.md`, `docs/audit/backend/MASTER_BACKEND_AUDIT.md`, and `docs/audit/backend/REMAINING_RISKS.md`.)*
