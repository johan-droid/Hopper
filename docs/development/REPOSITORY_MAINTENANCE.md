# Hopper — Repository Maintenance & Hygiene Guide (`REPOSITORY_MAINTENANCE.md`)

> **Authoritative Policy:** Every contributor and AI coding agent must follow this maintenance workflow to keep Hopper free of dead code, duplicate documentation, tracked build/test artifacts, and leaked environment files.

---

## 1. Repository Layout & Ownership Boundaries

| Directory / File | Responsibility | Rules |
|---|---|---|
| [`frontend/`](../../frontend/README.md) | Next.js 16.5 App Router (`app/`), React 19 UI (`src/`), Playwright E2E (`e2e/`), Vitest (`src/**/*.test.*`) | Keep all UI work inside `app/` and `src/`. Do not reintroduce standalone Vite builds or duplicate `vercel.json` files inside `frontend/`. |
| `backend/` | Express 4 API (`src/server/`), engine (`src/engine/`), AI gateway (`src/lib/ai/`), PostgreSQL durable queue (`src/queue/`, `src/workers/`), forward-only SQL migrations (`supabase/migrations/`), Vitest (`tests/`) | Never edit previously applied migrations (`0001`–`0034`). Never reintroduce Redis, BullMQ, Cloudflare, or Stripe/billing packages. |
| `scripts/ci/` | Automated CI & hygiene guards (`check-repo-hygiene.mjs`, `verify-no-committed-secrets.py`, `validate-workflows.py`, `bootstrap-pg-roles.mjs`) | Keep scripts dependency-free (Node 22+ or Python 3 stdlib/PyYAML). |
| `scripts/local/` | Local orchestration (`start.mjs`, `start-prod.mjs`, `doctor.mjs`, `validate.mjs`, `infra.mjs`) | Managed local dev/prod-parity test runner. |
| `docs/` | Canonical architecture, security, audit, deployment, operations, and development docs | One canonical doc per topic (indexed in [`docs/README.md`](../README.md)). Update existing docs instead of creating dated snapshots or duplicate plans. |
| `.github/workflows/` | GitHub Actions (`ci.yml`, `database-migrations.yml`, `security.yml`) | Build only on `main` (restrict new branch builds); use Node 22+, least-privilege `permissions`, and explicit SHAs or `vX` tags. |
| `vercel.json` | Root multi-service Vercel config (`backend` container + `frontend` Next.js) & scheduled `/api/cron/queue-drain` | Single source of truth for Vercel routing, schedules, and `git.deploymentEnabled` (`main` only). |

---

## 2. Standard Maintenance & Verification Commands

Run these commands from the repository root (`Hopper/`):

| Purpose | Command | What It Checks |
|---|---|---|
| **Repository hygiene** | `npm run repo:hygiene` | Tracked `.env`/keys, tracked build/test artifacts (`dist/`, `.next/`, `test-results/`, `LIFECYCLE_REPORT.md`), `.gitignore` completeness, retired deps, lockfiles, `vercel.json`, and canonical doc links. |
| **Workflow validation** | `python3 scripts/ci/validate-workflows.py` | Valid YAML, least-privilege `permissions`, constrained `uses:` action refs, and unsafe PR interpolation checks across `.github/workflows/`. |
| **Secret scan** | `python3 scripts/ci/verify-no-committed-secrets.py` | Scans `git ls-files` for private keys, cloud tokens, and forbidden credential files. |
| **Typecheck (all workspaces)** | `npm run lint` | Runs strict `tsc --noEmit` on `backend/` (`noImplicitAny`/strict) and `frontend/` (`noUnusedLocals`, `noUnusedParameters`). |
| **Backend unit & integration tests** | `npm test` | Runs Vitest across `backend/tests/`. |
| **Frontend unit tests** | `npm run test:frontend` | Runs Vitest across `frontend/src/**/*.test.*`. |
| **Production build** | `npm run build` | Builds backend bundle (`tsup`) and frontend Next.js Webpack build (`next build --webpack`). |
| **Full verify ladder** | `npm run verify` | Sequential `lint` → `test` → `build` via `scripts/local/validate.mjs`. |
| **Browser E2E tests** | `npm --prefix frontend run test:e2e` | Builds Next.js production bundle and executes Playwright desktop + mobile suites. |
| **Dependency security check** | `npm audit --omit=dev --audit-level=high` | Audits production dependencies for critical/high advisories. |

---

## 3. Keeping Generated Artifacts & Secrets Out of Git

The root [`.gitignore`](../../.gitignore) excludes generated outputs and secret-bearing local files:
- Dependencies & caches: `node_modules/`, `*.tsbuildinfo`, `.vercel/`, `.runtime/`, `.system_generated/`
- Build outputs: `dist/`, `.next/`, `coverage/`
- E2E / screenshot / lifecycle outputs: `test-results/`, `.playwright-mcp/`, `docs/screenshots/`, `docs/design/screenshots/`, `backend/LIFECYCLE_REPORT.md`, `LIFECYCLE_REPORT.md`
- Secrets & environments: `.env*` (except `*.env.example`), `*.pem`, `*.key`, `*.secret*`, `*.credentials*`, `*.sql.bak`, `*.dump`

When running Playwright locally or `npm --prefix backend run lifecycle`, always verify `git status -s` shows zero leftover temporary files before committing.

---

## 4. Documentation & Dependency Hygiene Rules

1. **No Duplicate Plans or Snapshots:** Record architectural changes in [`docs/architecture/`](../architecture/SYSTEM_OVERVIEW.md), decisions in [`ADR_INDEX.md`](../decisions/ADR_INDEX.md), and live implementation status in [`CURRENT_STATE.md`](../project/CURRENT_STATE.md). Delete superseded one-off plans rather than leaving stale copies in `docs/`.
2. **Keep `docs/README.md` & `docs/onboarding/` Synchronized:** Any newly added permanent doc under `docs/` must be listed in [`docs/README.md`](../README.md), and any deleted doc must be removed from the index. Whenever entrypoints, API routes, DB tables, or dev commands change, update the matching guide in [`docs/onboarding/`](../onboarding/README.md) in the same commit.
3. **Dependency Discipline:** Do not perform indiscriminate dependency upgrades during cleanup. When removing an unused workspace dependency, remove it from both the workspace manifest and the root + workspace lockfiles cleanly, and re-verify `npm run build`, `npm test`, and `npm run test:frontend`.
4. **CI & Branch Policy:** Do not create new branches; `npm run repo:hygiene` and `python3 scripts/ci/validate-workflows.py` run automatically inside `.github/workflows/ci.yml` (`quality-gate`) on `main`, and [`vercel.json`](../../vercel.json) restricts automated deployments to `main`.
