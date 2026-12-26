# Hopper — Quick Reference Cheat Sheet

Keep this page bookmarked for daily engineering work in Hopper.

---

## 1. Essential Commands (Run from Repo Root)

```bash
npm run infra:up            # Start local PostgreSQL 16 + pgvector Docker container
npm run doctor              # Verify Node >=22, Docker Postgres, and env configuration
npm run migrate             # Apply SQL migrations (0001..0034) cleanly
npm run dev                 # Start backend API + queue worker + Next.js frontend
npm run dev:worker          # Run standalone polling queue worker
npm run lint                # Strict tsc --noEmit on backend & frontend
npm test                    # Backend Vitest suites (unit, DB, RLS, security, AI)
npm run test:frontend       # Frontend Vitest suites (hooks, API, store, components)
npm run build               # Build backend (tsup) + frontend (next build --webpack)
npm run verify              # Run lint -> test -> build sequentially
npm run repo:hygiene        # Check secrets, tracked artifacts, lockfiles, retired deps, docs links
npm --prefix frontend run test:e2e   # Run Playwright desktop + mobile E2E tests
```

---

## 2. Architecture & File Locator

| What You Need to Touch | Exact File Path |
|---|---|
| Express App & Middleware Order | `backend/src/server/app.ts` |
| Production Env Config Checks | `backend/src/server/config.ts` |
| Error Envelope (`ApiError`) | `backend/src/server/middleware/error-handler.ts` |
| Tenant & Role Authorization | `backend/src/server/middleware/tenant-access.ts`, `rbac.ts` |
| GitHub OAuth & Async Sync Routes | `backend/src/server/routes/auth.ts` |
| GitHub Webhook Ingress | `backend/src/server/routes/webhooks.ts` |
| Cron Queue Drain Endpoint | `backend/src/server/routes/cron.ts` |
| 8-Stage Engine Coordinator | `backend/src/engine/index.ts` |
| Log Normalization & Secret Redaction | `backend/src/lib/parser/ci-log-pipeline.ts`, `secret-scrubber.ts`, `log-slicer.ts` |
| Fingerprinting & Flakiness Engine | `backend/src/lib/parser/fingerprinter.ts`, `backend/src/lib/moat/flakiness-engine.ts` |
| AI Gateway, Tasks & Orchestrator | `backend/src/lib/ai/gateway/gateway.ts`, `task-registry.ts`, `orchestration/agent-orchestrator.ts` |
| PostgreSQL Outbox & Consumer | `backend/src/queue/job-store.ts`, `consumer.ts` |
| SQL Migrations | `backend/supabase/migrations/0001..0034` (`backend/src/db/migrator.ts`) |
| Frontend Routes & Auth Guard | `frontend/src/lib/routes.ts`, `frontend/src/app/RequireAuth.tsx` |
| Frontend API Client & Sync Hooks | `frontend/src/api/client.ts`, `frontend/src/api/hooks.ts`, `frontend/src/api/schema.ts` |
| Auth Session & Active Workspace | `frontend/src/features/auth/useSession.ts`, `frontend/src/features/workspace/WorkspaceProvider.tsx` |
| Vercel Routing & Cron Schedule | `vercel.json` |

---

## 3. Core API Prefixes (`/api/*`)

- **Auth & Sync:** `GET /api/auth/github`, `/github/callback`, `/session`, `/me`, `POST /logout`, `POST /sync`, `GET /sync-status`
- **Webhooks & Cron:** `POST /api/webhooks/github`, `POST /api/cron/queue-drain`, `GET /api/health`
- **Diagnosis & History:** `GET /api/diagnose/history`, `POST /api/diagnose/adhoc`
- **Tenants & Data:** `/api/workspaces/*`, `/api/organizations`, `/api/repositories/*`, `/api/failures/*`, `/api/signatures/*`, `/api/dashboard/:orgSlug`
- **User & Ops:** `/api/user/*`, `/api/onboarding/*`, `/api/notifications/*`, `/api/feedback/*`, `/api/security-reports/*`, `/api/metrics`, `/api/telemetry`

---

## 4. Key Environment Variables (`.env.example`)

- **Required in Prod:** `DATABASE_URL`, `JWT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET`, `HOPPER_ENCRYPTION_KEY`, `CRON_SECRET`
- **Migrations Only:** `DIRECT_URL`, `HOPPER_APP_PASSWORD` (min 16 chars)
- **GitHub:** `GITHUB_APP_ID`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`
- **AI:** `AI_PROVIDER` (`groq` | `nvidia-nim` | `anthropic` | `openai` | `mock`), `GROQ_API_KEY`, `NVIDIA_NIM_API_KEY`, `AI_REQUEST_TIMEOUT_MS`
- **CORS & URLs:** `FRONTEND_URL`, `APP_URL`, `CORS_ALLOWED_ORIGINS`, `NEXT_PUBLIC_API_URL` (empty for same-origin)
