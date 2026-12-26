# Hopper — Agent Governance & Technical Operating Manual (AGENTS.md)

> **Mandatory Entry Point:** This document is the single authoritative entry point for any AI coding agent working in the Hopper repository. Every agent must read this file first before inspecting or altering code.

---

## 1. What Hopper Is

**Hopper** is an automated CI/CD failure diagnosis engine and SDLC lifecycle runner named after Rear Admiral Grace Hopper (compiler pioneer and finder of the first literal computer bug).

When automated tests or workflow jobs fail in CI (e.g. GitHub Actions), developers waste hours scrolling through 50MB+ raw terminal logs, debugging non-deterministic flaky failures, and diagnosing opaque infrastructure timeouts.

Hopper solves this by:
1. **Ingesting failed CI events** via cryptographically verified GitHub webhooks (<50ms ingress).
2. **Persisting events to a durable PostgreSQL outbox** with at-least-once delivery and replay deduplication.
3. **Streaming, slicing, and scrubbing raw logs** (capping extraction at tail 300 KB, stripping ANSI codes, and scrubbing sensitive credentials like AWS keys, GitHub tokens, and database URIs).
4. **Fingerprinting failures** by normalizing volatile tokens (UUIDs, memory addresses, timestamps, file line numbers) into canonical SHA-256 signatures to collapse repeated occurrences.
5. **Detecting and scoring flakiness** across commit SHAs, retries, and branches using an additive `2–99` heuristic (`modelType: 'heuristic'`; not a calibrated Bayesian posterior).
6. **Generating root-cause diagnoses** with actionable fixes via AI reasoning (supporting Groq API, NVIDIA NIM Catalog, Anthropic Claude, OpenAI, or deterministic local mock fallback).
7. **Posting sticky pull-request comments** with full diagnostic summaries, preventing PR noise by continuously updating a single diagnostic comment.

Hopper is **not** a generic CI/CD dashboard, **not** a generic chatbot, and **not** a task runner clone. It is a specialized, high-precision intelligence layer for CI failure diagnosis.

---

## 2. Single-Agent Development Governance

To prevent agent divergence, hallucinated progress, and fragmented code ownership, this repository operates under a strict **Single-Agent Development Model**:

1. **One Primary Coding Agent:** One single agent owns end-to-end repository analysis, design, implementation, testing, verification, and documentation.
2. **No Subagents or Swarms:** The primary agent **must not** spawn subagents, delegate tasks to parallel autonomous background agents, or set up multi-agent swarms.
3. **No Scattered Instructions:** There are no competing `CLAUDE.md`, `GEMINI.md`, or `.cursorrules` files. `AGENTS.md` is the only authoritative agent configuration.
4. **Evidence-Based Completion:** Never mark a task, feature, or milestone complete based merely on the existence of code files or schemas. Functionality is verified exclusively through passing tests (`npm test`, `npm run test:frontend`, `npm run doctor`), automated builds (`npm run build`), or live execution logs.
5. **Documentation Discipline:** Every architectural decision or state change must be recorded in authoritative docs (`docs/project/CURRENT_STATE.md`, `docs/decisions/ADR_INDEX.md`). Do not create transient daily logs or redundant progress reports.

### Explicit Prohibitions for Agents
- **DO NOT** reintroduce retired architecture: **Redis, BullMQ, Cloudflare Workers, Cloudflare Pages, Wrangler, and Cloudflare Workers AI have been permanently removed.** Do not re-add dependencies or configuration for them.
- **DO NOT** create redundant documentation or duplicate implementation plans. Update canonical docs in `docs/`.
- **DO NOT** invent or fabricate implementation status, test metrics, or deployment URLs.
- **DO NOT** commit real secrets, private keys, or actual credentials into repository files.
- **DO NOT** perform breaking database changes or destructive operations on git history.

---

## 3. Technology Stack & Actual Architecture

The repository is structured as an npm workspaces monorepo:

| Layer | Technology | Key Files & Location |
|---|---|---|
| **Frontend** | Next.js 16 (App Router), React 19, Tailwind CSS, TanStack Query v5, Zustand | `frontend/` (entry: `frontend/app/layout.tsx`, `frontend/app/page.tsx`) |
| **Backend API** | Node.js 20+, Express 4, TypeScript, Zod | `backend/` (entry: `backend/src/server/app.ts`, `backend/src/server/index.ts`) |
| **Database & Search** | PostgreSQL 16 (local/CI) / 17.11 (live Supabase) with `pgvector` extension | `backend/supabase/migrations/0001_initial_schema.sql` .. `0034_queue_processed_events_lease_and_recovery.sql` |
| **Queue & Outbox** | PostgreSQL durable outbox (`hopper_job_queue`, `hopper_job_dead_letters`) + `vercel.json` scheduled `/api/cron/queue-drain` | `backend/src/queue/` (`job-store.ts`, `consumer.ts`, `transport.ts`), `vercel.json` |
| **AI Intelligence** | Multi-provider Agentic AI Gateway: Groq (Primary), NVIDIA NIM (Secondary), Anthropic, OpenAI, Deterministic Fallback | `backend/src/lib/ai/gateway/`, `backend/src/lib/ai/diagnose.ts` |
| **Agent Orchestrator** | 6-stage bounded diagnostic orchestrator with safe read-only tools and line-grounded validation | `backend/src/lib/ai/gateway/orchestration/` |
| **Authentication** | GitHub OAuth (session JWTs with HMAC-signed serverless state) + Supabase Auth | `backend/src/server/routes/auth.ts`, `backend/src/server/middleware/auth.ts` |
| **Product Model** | **Hopper is currently free to use. No subscription or payment is required.** (Billing/Stripe removed) | `backend/tests/free-product.test.ts` |
| **Hosting & Ingress** | Vercel multi-service routing (`services: { backend, frontend }` in `vercel.json`) | `vercel.json` |

---

## 4. Authoritative Documentation Index

When making architectural, implementation, or operational changes, refer to and update the canonical documents:

```text
docs/
├── README.md                           # Documentation directory overview and navigation
├── onboarding/                         # Progressive new-developer tour (01..15 + Quick Ref + First Day)
│   ├── README.md                       # Onboarding index & reading paths
│   ├── 01_START_HERE.md                # Architecture mental models & role guide
│   └── QUICK_REFERENCE.md              # One-page commands, routes, env vars & core file map
├── product/
│   └── VISION.md                       # Product mission, core value prop, free product model, non-goals
├── architecture/
│   ├── SYSTEM_OVERVIEW.md              # System topology, event flows, and delivery guarantees
│   ├── ARCHITECTURE.md                 # Backend & frontend structural design and subsystems
│   ├── DATA_MODEL.md                   # Complete database schema, ERD, RLS policies, functions
│   ├── STATE_MANAGEMENT.md             # Server/client/auth/URL/form state ownership and cache lifecycle
│   ├── DATA_PROVENANCE.md              # Real-data provenance matrix for every authenticated route
│   ├── INTEGRATIONS.md                 # GitHub App, Groq, NVIDIA NIM, Vercel, and AI providers
│   └── AI_GATEWAY.md                   # Multi-provider AI gateway, routing, resilience, and orchestrator
├── development/
│   ├── GETTING_STARTED.md              # Prerequisites, local environment setup, and CLI tools
│   ├── DEVELOPMENT_GUIDELINES.md       # Coding conventions, API standards, and migration policy
│   ├── TESTING.md                      # Testing framework, test suites, E2E, and simulation
│   └── CONTRIBUTING.md                 # Branching strategy, review criteria, and git workflow
├── project/
│   ├── CURRENT_STATE.md                # Authoritative implementation status and test ledger
│   ├── ROADMAP.md                      # Phased engineering roadmap and milestones
│   ├── TASKS_AND_GAPS.md               # Actionable tasks, gap matrix, and acceptance criteria
│   └── KNOWN_ISSUES.md                 # Active and resolved defect register and limitations
├── security/
│   └── SECURITY_OVERVIEW.md            # Threat model, tenant isolation, secret scrubbing, auth
├── engineering/
│   └── REPOSITORY_CLEANUP_BASELINE.md  # Cleanup baseline metrics and deletion register
├── audit/backend/
│   ├── MASTER_BACKEND_AUDIT.md         # 13-phase backend audit summary and verdicts
│   ├── FINAL_SECURITY_ASSESSMENT.md    # Consolidated security posture
│   ├── DATABASE_AND_MIGRATION_REPORT.md # PostgreSQL 16/17 + pgvector & migrations 0001–0034
│   ├── BACKEND_RELIABILITY_REPORT.md   # Queue, GitHub, AI gateway & operational reliability
│   ├── REMEDIATION_SUMMARY.md          # BE-001..BE-066 consolidated table
│   ├── REMAINING_RISKS.md              # Active launch gates (BE-018, SEC-003, VCR, protection)
│   └── FINAL_VERIFICATION_LEDGER.md    # Full verification ladder outputs
└── decisions/
    └── ADR_INDEX.md                    # Architecture Decision Records (ADR-001 through ADR-007)
```

---

## 5. Development & Verification Workflow

### 5.1 Local Environment Setup
```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example backend/.env
# Update DATABASE_URL and GITHUB_APP_WEBHOOK_SECRET for local testing

# 3. Start PostgreSQL 16 + pgvector container
npm run infra:up

# 4. Verify environment preflight
npm run doctor

# 5. Run full-stack development environment (API, worker, and frontend)
npm run dev
```

### 5.2 Verification Commands
Every agent change must pass the following verification ladder before being considered complete:

```bash
# 1. Typecheck & static validation (backend + frontend)
npm run lint

# 2. Backend test suite (68 test files / 530 tests)
npm test

# 3. Frontend test suite (15 test files / 116 tests)
npm run test:frontend

# 4. Production build check
npm run build

# 5. Browser E2E (desktop + mobile, production build; CI green on main b64210b)
npm --prefix frontend run test:e2e

# 6. Full 8-stage SDLC lifecycle run (no root script; workspace command)
npm --prefix backend run lifecycle
```

### 5.3 Known Operational & Architectural Invariants
- **`BE-018` (partial):** Express does not yet call `withTenantContext()`/`withWorkspaceContext()` per request; tenant isolation is enforced in app code while RLS defends PostgREST/Supabase roles (`0032` grants `hopper_app` AI system table writes).
- **`SEC-003`:** Retired `0008` baseline `hopper_app` password is rejected in production startup; rotate out-of-band on Supabase (`docs/security/CREDENTIAL_ROTATION_RUNBOOK.md`).
- **Vercel Container Registry (Hobby):** 50-image repository cap on `vcr.vercel.com/.../hopper/backend`. Keep old images pruned periodically (`vercel vcr image ls backend --project hopper`).
- **Vercel Deployment Protection:** Public `curl` to `https://hopper-rho.vercel.app` currently hits `302 Protected by Vercel Authentication` — configure bypass/public access before expecting external GitHub webhooks to deliver.
- **GitHub Actions CI:** Uses `NODE_VERSION: '22'` (Vitest 5 requires `Map.groupBy`).

### 5.4 Git Delivery Policy
- **Restrict Building New Branches (`main`-Only Workflow):** Do **not** create new branches (`feat/*`, `fix/*`, `chore/*`, `audit/*`, `migration/*`) or trigger preview branch builds. Work and deliver verified commits directly on `main`. Both GitHub Actions (`.github/workflows/*.yml`) and Vercel (`vercel.json` `git.deploymentEnabled`) restrict automated builds and deployments to `main`.
- Do not force-push, never rewrite published history, and never commit secrets, private keys, or real credentials (see §2).
- Never bypass failing checks or branch protections; report the pushed commit SHA and verification results in the final response.
- Do not casually move or delete core directories (`backend/src/`, `backend/supabase/migrations/`, `backend/tests/`, `frontend/app/`, `frontend/src/`, `frontend/e2e/`, `vercel.json`, `.github/workflows/`).

---

## 6. Coding & Implementation Conventions

1. **TypeScript Strictness:** Strict typing is enforced. No `any` types without explicit justification. Use Zod schemas (`backend/src/engine/types.ts` and `frontend/src/api/schema.ts`) for data validation at all boundaries.
2. **Error Handling:** Use `ApiError` (`backend/src/server/middleware/error-handler.ts`) for API route exceptions. Never return ad-hoc error structures. All errors must follow `{ success: false, error: { code, message, details }, requestId }`.
3. **Database Changes:** All schema changes must be forward-only, idempotent migrations located in `backend/supabase/migrations/` using timestamp/sequence naming (e.g. `0014_*.sql`). Never modify already-applied migrations. Every new table must declare explicit Row-Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`).
4. **Tenant Isolation:** All data access must be scoped to the authenticated user's active workspace and organization. Never execute unfiltered queries against multi-tenant tables.
5. **Secret Redaction:** Any log processing or diagnostic extraction must pass through `SecretScrubber` (`backend/src/lib/parser/secret-scrubber.ts`) before database persistence or transmission to an AI provider.
6. **Single Canonical Location:** If you fix a defect or update an architecture component, immediately update its entry in `docs/project/CURRENT_STATE.md`, `docs/project/KNOWN_ISSUES.md`, and affected `docs/onboarding/` guides.
