# 12 — Local Development Guide

This guide walks through setting up, running, and testing Hopper cleanly on a developer workstation.

---

## 1. Prerequisites

- **Node.js `>=22`** (required in root [`package.json`](../../package.json); Vitest 5 depends on Node 22 runtime APIs such as `Map.groupBy`).
- **npm 10+** (workspace resolution across `backend/` and `frontend/`).
- **Docker** (for local PostgreSQL 16 + `pgvector` container via `npm run infra:up`).
- **Python 3** (used by `scripts/ci/validate-workflows.py` and `scripts/ci/verify-no-committed-secrets.py`).

---

## 2. Environment Setup

```bash
# 1. Install dependencies across workspaces
npm install

# 2. Copy authoritative environment template
cp .env.example backend/.env
```

Edit `backend/.env` (never commit `.env`—it is git-ignored and blocked by CI hygiene):
- Set `DATABASE_URL` (local PostgreSQL runtime role / dev connection).
- Set `JWT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET`, and `HOPPER_ENCRYPTION_KEY` (e.g., `openssl rand -hex 32` for local testing).
- Keep `AI_PROVIDER=mock` for zero-cost offline testing, or set `AI_PROVIDER=groq` with `GROQ_API_KEY` when testing live AI diagnoses.

---

## 3. Starting PostgreSQL, Migrations & Full Stack

```bash
# Start PostgreSQL 16 + pgvector Docker container
npm run infra:up

# Check local tools, DB connectivity, and configuration
npm run doctor

# Apply forward-only SQL migrations (0001..0034)
npm run migrate

# Start Backend API + Durable Queue Worker + Frontend UI
npm run dev
```

Useful operational scripts defined in [`package.json`](../../package.json):
- `npm run status` — Check running local dev processes.
- `npm run stop` — Stop local dev processes cleanly.
- `npm run infra:down` / `npm run infra:reset` — Stop or reset local Postgres Docker container.
- `npm run start:local` — Run production-parity local orchestration (`scripts/local/start-prod.mjs`).
- `npm run dev:worker` (or `npm --prefix backend run worker -- --once`) — Run the PostgreSQL queue worker independently.

---

## 4. Running the Verification Ladder

| Check | Command | What It Verifies |
|---|---|---|
| **Repo Hygiene** | `npm run repo:hygiene` | No tracked secrets/artifacts, lockfiles intact, retired deps absent, Markdown links valid |
| **Workflow & Secret Scans** | `python3 scripts/ci/validate-workflows.py && python3 scripts/ci/verify-no-committed-secrets.py` | GitHub Actions YAML security & tracked secret scan |
| **TypeScript Checks** | `npm run lint` | Strict `tsc --noEmit` across `backend/` and `frontend/` (no separate ESLint config) |
| **Backend Tests** | `npm test` | Backend Vitest unit, security, RLS, AI gateway, queue, and parser suites |
| **Frontend Tests** | `npm run test:frontend` | Frontend Vitest hook, store, API client, and component unit suites |
| **Production Build** | `npm run build` | `tsup` backend bundle + Next.js Webpack build (`next build --webpack`) |
| **Local Orchestration Suite** | `npm run test:local` | Managed local lifecycle verification (`scripts/local/tests/test-orchestrator.mjs`) |
| **Playwright E2E** | `npm --prefix frontend run test:e2e` | Desktop + mobile end-to-end UI tests against production Next build |
| **SDLC Lifecycle CLI** | `npm --prefix backend run lifecycle` | Full 8-stage engine offline lifecycle verification |
| **Full Local Gate** | `npm run verify` | Runs `lint` -> `test` -> `build` sequentially |

> **Remember:** Remove any untracked Playwright `test-results/` or `.playwright-mcp/` output directories if running E2E locally (already `.gitignore`d, keep working tree clean).
