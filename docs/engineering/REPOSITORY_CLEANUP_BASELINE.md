# Hopper Repository Cleanup Baseline & Deletion Register

**Branch:** `chore/repository-cleanup-and-stability`  
**Base Commit (`origin/main`):** `b64210b` (after PR #22, #23, #24, and #25)  
**Date:** 2026-12-22

---

## 1. Phase Zero Baseline Metrics

| Metric | Before Cleanup | After Cleanup | Notes |
|---|---|---|---|
| Total tracked files | `913` | `803` | `-111` obsolete `.md` deleted, `+1` baseline report added |
| Total tracked Markdown files | `442` | `332` | `docs/` reduced `181 → 72` (`-60%`) |
| Backend source (`backend/src/`) | Preserved | Preserved | Zero source files moved or deleted |
| Frontend source (`frontend/app/`, `frontend/src/`) | Preserved | Preserved | Zero source files moved or deleted |
| Backend test files (`backend/tests/*.test.ts`) | `68` (`530` tests) | `68` (`530` tests) | 100% preserved |
| Frontend unit test files (`frontend/src/**/*.test.*`) | `15` (`116` tests) | `15` (`116` tests) | 100% preserved |
| Playwright E2E specs (`frontend/e2e/*.spec.ts`) | `19` | `19` | 100% preserved |
| Database migrations (`backend/supabase/migrations/*.sql`) | `34` (`0001`–`0034`) | `34` (`0001`–`0034`) | 100% preserved; zero edits |
| Config / deployment files | Preserved | Preserved | `vercel.json`, `package*.json`, `tsconfig.json`, `next.config.mjs`, `docker-compose.yml`, `backend/Dockerfile`, `.github/workflows/*`, `.env.example` untouched |

*(The remaining `250` `.md` files under `.agents/` are installed skill definitions and were intentionally preserved.)*

---

## 2. Classification Matrix

| Classification | Paths | Action Taken |
|---|---|---|
| **Core** | `backend/src/`, `frontend/app/`, `frontend/src/`, `scripts/` | **Preserved** (zero moves — avoids breaking Next.js App Router, Vercel container roots, and imports) |
| **Test** | `backend/tests/`, `frontend/src/**/*.test.*`, `frontend/e2e/` | **Preserved** |
| **Configuration** | `vercel.json`, `package.json`, `package-lock.json`, `backend/Dockerfile`, `docker-compose.yml`, `.github/workflows/`, `.env.example`, `backend/.env.example`, `frontend/.env.example` | **Preserved** |
| **Migration** | `backend/supabase/migrations/0001_*.sql` .. `0034_*.sql` | **Preserved** (forward-only history intact) |
| **Essential Docs** | `README.md`, `AGENTS.md`, `SECURITY.md`, `LICENSE`, `docs/architecture/`, `docs/operations/`, `docs/security/`, `docs/decisions/`, `docs/deployment/`, `docs/development/`, `docs/project/`, `docs/product/`, `docs/audit/` (incl. `docs/audit/backend/`), `docs/design/` | **Preserved & synced** (`AGENTS.md`, `docs/README.md`, `OPERATIONAL_RUNBOOK.md`, `FREE_TIER_CAPABILITIES.md`) |
| **Unknown / Indirect** | `design.md`, `.hallmark/`, `backend/LIFECYCLE_REPORT.md` | **Preserved** (`design.md`/`.hallmark/` referenced by design/project docs; `LIFECYCLE_REPORT.md` written by `backend/src/cli/lifecycle.ts`) |
| **Obsolete / Duplicate** | `plan.md`, `docs/superpowers/`, `docs/DASHBOARD_REDESIGN.md`, `docs/REDESIGN_TEST_REPORT.md`, `docs/DESIGN_SYSTEM.md`, `docs/archive/` | **Deleted** (see Deletion Register §3) |

---

## 3. Deletion Register (All Reversible in Git History)

| Original Path | Count | Reason for Deletion | Evidence of Obsolescence | Replacement / Knowledge Location |
|---|---:|---|---|---|
| `plan.md` | 1 | Superseded landing page implementation plan | Bento landing page is already implemented and live; zero references in code/CI/active docs | `frontend/src/features/marketing/` |
| `docs/superpowers/plans/2026-12-16-production-remediation.md` | 1 | Superseded Dec 16 remediation plan | Billing removal & remediation already merged; zero references anywhere | `docs/audit/backend/REMEDIATION_SUMMARY.md` |
| `docs/DASHBOARD_REDESIGN.md` | 1 | Stale historical snapshot citing removed `BillingPage.tsx` | Zero external references; self-labeled historical snapshot | `docs/design/HOPPER_DESIGN_SYSTEM.md` |
| `docs/REDESIGN_TEST_REPORT.md` | 1 | Stale test snapshot citing removed `/app/settings/billing` | Zero external references; self-labeled historical snapshot | `docs/audit/backend/FINAL_VERIFICATION_LEDGER.md` |
| `docs/DESIGN_SYSTEM.md` | 1 | Duplicate copy of canonical design system doc | Zero references anywhere in repo | `docs/design/HOPPER_DESIGN_SYSTEM.md` |
| `docs/archive/` (`audit/`, `engineering/`, `execution/`, `frontend/`, `local/`, `spec/`, `strategy/`, `verification/`) | 106 | Unreferenced historical phase/strategy archives | Zero external references (`git grep docs/archive` excluding itself returned empty); zero ADR, license, compliance, migration, or rotation docs inside | Canonical `docs/audit/backend/`, `docs/architecture/`, `docs/operations/`, `docs/security/` |

**Total removed:** `111` obsolete Markdown files. Zero source, test, migration, or configuration files were deleted or modified.
