# 03 — Project Structure

Hopper is an **npm workspaces monorepo** (`package.json` declares `"workspaces": ["backend", "frontend"]`) managed with Node.js `>=22`.

---

## 1. Top-Level Repository Map

```text
Hopper/
├── package.json              # Root workspace scripts (dev, build, lint, test, verify, repo:hygiene)
├── vercel.json               # Multi-service Vercel routing (frontend Next.js + backend container + cron)
├── AGENTS.md                 # Authoritative single-agent governance & repository invariants
├── README.md                 # Public project overview & setup guide
├── .env.example              # Annotated template of all environment variables (never commit .env!)
├── .github/workflows/        # GitHub Actions CI workflows (main-only triggers)
│   ├── ci.yml                # Quality gate, backend/frontend Vitest suites, build, Playwright E2E
│   ├── database-migrations.yml # PostgreSQL 16 + pgvector clean-install & repeat migration verification
│   └── security.yml          # Secret scanning, dependency audit, workflow security checks
├── scripts/
│   ├── ci/                   # CI gates: check-repo-hygiene.mjs, validate-workflows.py, verify-no-committed-secrets.py, bootstrap-pg-roles.mjs
│   └── local/                # Local dev orchestrator: start.mjs, start-prod.mjs, doctor.mjs, infra.mjs, validate.mjs
├── docs/                     # Structured technical docs + docs/onboarding/ developer tour
├── backend/                  # Express 4 API, PostgreSQL repositories, durable queue, engine, AI gateway
└── frontend/                 # Next.js 16.5 App Router + React 19 UI + Playwright E2E tests
```

---

## 2. Inside `backend/`

```text
backend/
├── package.json              # Express 4, pg, zod, commander, dotenv, tsup, vitest
├── Dockerfile                # Production container image built by Vercel (`services.backend.runtime: "container"`)
├── bin/hopper.js             # CLI binary entrypoint (`commander`)
├── supabase/migrations/      # 34 forward-only SQL migrations (`0001_initial_schema.sql` .. `0034_queue_processed_events_lease_and_recovery.sql`)
├── src/
│   ├── index.ts              # Main library barrel exporting parser, engine, db, queue, workers, server
│   ├── cli/                  # CLI runner (`hopper doctor|migrate|simulate|lifecycle`)
│   ├── db/
│   │   ├── client.ts         # Pool creation, runtime vs migration pools, `withTransaction`
│   │   ├── migrator.ts       # Advisory-locked SQL migration runner (`runMigrations`)
│   │   ├── types.ts          # Domain row interfaces
│   │   └── repositories/     # 12 focused SQL repositories (parameterized queries only)
│   ├── engine/               # 8-stage `HopperEngine` pipeline (ingestion..observability)
│   ├── lib/
│   │   ├── ai/               # `AiGateway`, `AgentOrchestrator`, `AiBudgetController`, embeddings, deterministic fallback
│   │   ├── github/           # App JWTs, OAuth exchange, pagination API client, rate limiter, PR reporter, sync service
│   │   ├── moat/             # Additive heuristic flakiness scorer (`flakiness-engine.ts`)
│   │   ├── observability/    # Alert evaluation & Slack/Discord alert dispatch
│   │   ├── parser/           # ANSI stripper, secret scrubber, 300KB tail log slicer, SHA-256 fingerprinter
│   │   ├── security/         # AES-GCM credential encryption (`credential-crypto.ts`)
│   │   ├── telemetry/        # Audit logs & operational telemetry recorder + pruning
│   │   └── workspaces/       # Active workspace resolution & ownership verification (`active-workspace.ts`)
│   ├── queue/                # PostgreSQL durable outbox (`job-store.ts`, `consumer.ts`, `ci-queue.ts`, `coordination.ts`)
│   ├── server/
│   │   ├── app.ts            # `createApp()`: Express middleware chain, `/api/health`, router mounting
│   │   ├── config.ts         # `validateRuntimeConfig()` & body-limit parsing
│   │   ├── index.ts          # HTTP server listener & graceful shutdown
│   │   ├── middleware/       # Auth, RBAC, tenant-access, security headers, tracing, rate-limiting, error-handler
│   │   └── routes/           # 19 modular Express routers (`auth`, `webhooks`, `cron`, `diagnose`, `workspaces`, etc.)
│   └── workers/
│       ├── index.ts          # `startWorkers()`, `runWorkerOnce()`, `stopWorkers()`
│       ├── worker-entry.ts   # CLI polling entrypoint (`npm run worker`)
│       └── processors/       # `workflow-job.processor.ts`, `github-sync.processor.ts`, `slack-alert.processor.ts`
└── tests/                    # Comprehensive Vitest unit, integration, RLS, security, parser, and AI gateway tests
```

---

## 3. Inside `frontend/`

```text
frontend/
├── package.json              # Next.js 16.5, React 19, React Router 7, TanStack Query 5, Zustand 5, Tailwind, Vitest, Playwright
├── next.config.mjs           # Next.js configuration
├── app/                      # Next.js App Router entry routes (`/`, `/login`, `/signup`, `/auth`, `/dmca`, `/app/*`, `/dashboard/feedback`, `/admin/feedback`)
│   ├── layout.tsx            # Self-hosted `Inter` & `JetBrains Mono` fonts, metadata, dark/light theme bootstrap script
│   └── providers.tsx         # TanStack Query `QueryClientProvider`, `useSessionBootstrap`, theme application, `ToastProvider`
├── src/
│   ├── api/
│   │   ├── client.ts         # `request()`, `ApiError`, bearer/cookie fetch, response Zod validation
│   │   ├── hooks.ts          # React Query hooks, optimistic updates, centralized `useSyncGitHubMutation`
│   │   └── schema.ts         # Shared Zod schemas for API payloads
│   ├── app/
│   │   └── RequireAuth.tsx   # Client-side UX route guard redirecting unauthenticated sessions to `/login`
│   ├── components/
│   │   ├── layout/           # `AppShell`, `Sidebar`, `Topbar`, `QuickStartStrip`
│   │   └── ui/               # Design primitives, `MotionPrimitives`, `CommandPalette`, `TourSpotlightOverlay`
│   ├── features/             # Domain UI modules (`overview`, `investigations`, `repositories`, `activity`, `failures`, `diagnoses`, `trends`, `integrations`, `settings`, `feedback`, `auth`, `workspace`, `marketing`)
│   ├── hooks/                # Reusable React hooks (`useDebouncedValue`)
│   ├── lib/                  # `routes.ts`, formatting utilities, Supabase client
│   ├── store/                # `useUiStore` (selected workspace ID, theme, persisted UI prefs — zero auth secrets)
│   └── styles/               # `globals.css`, `tokens.css` (Obsidian/Zinc + Emerald palette), `motion.css`
└── e2e/                      # Playwright desktop & mobile E2E test suites
```

---

## 4. What to Avoid Touching Casually

- **Applied SQL migrations** (`backend/supabase/migrations/0001`–`0034`): Never edit an already-applied migration; always add a new forward-only, idempotent `0035_*.sql` file.
- **`scripts/ci/check-repo-hygiene.mjs` guarded paths**: Standalone Vite (`frontend/vite.config.ts`, `frontend/src/main.tsx`, `frontend/vercel.json`) has been intentionally retired in favor of Next.js 16 + root `vercel.json`.
- **Legacy `docs/audit/` historical snapshots**: Treat `docs/project/CURRENT_STATE.md` and `docs/onboarding/` as the living truth rather than editing historical point-in-time snapshots.
