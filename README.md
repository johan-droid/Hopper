# Hopper ⚡

[![CI](https://github.com/johan-droid/Hopper/actions/workflows/ci.yml/badge.svg)](https://github.com/johan-droid/Hopper/actions/workflows/ci.yml)

**CI/CD Failure Diagnosis Engine & SDLC Lifecycle Runner.**

Hopper ingests failing continuous-integration runs, slices and sanitizes raw terminal logs, fingerprints error patterns into a historical signature store, scores flakiness across runs, and delivers structured root-cause diagnoses directly to pull requests.

> Named after **Rear Admiral Grace Hopper** — compiler pioneer, programming-languages visionary, and finder of the first literal computer bug.

---

## Highlights

- ⚡ **Zero-YAML Setup:** Connects through a GitHub App installation without editing existing workflows.
- ⏱️ **Bounded Diagnosis Pipeline:** Trims 50 MB+ CI logs to a 300 KB tail, strips ANSI noise, redacts secrets, and produces a structured diagnosis. Sub-15-second diagnosis is a design target, not a measured production SLA.
- 🛡️ **Failure Signature Moat:** Hashes normalized stack traces (SHA-256) and stores them in PostgreSQL with `pgvector` to collapse repeat occurrences and track recurrence.
- 🎯 **Bayesian Flakiness Engine:** Separates genuine breakages from non-deterministic failures across retries, PRs, and branches.
- 🤖 **Multi-Provider AI Intelligence:** Agentic gateway over **Groq** (primary), **NVIDIA NIM Catalog**, **Anthropic Claude**, and **OpenAI**, with automatic failover, circuit breakers, budget control, and a deterministic offline fallback.
- 💬 **Sticky Pull-Request Comments:** Continuously updates one diagnostic comment instead of posting noise on every run.
- 🔒 **Multi-Tenant Isolation:** PostgreSQL Row-Level Security on every `public` table, a dedicated unprivileged runtime role, and no direct PostgREST access for `anon`/`authenticated`.

---

## How It Works

```mermaid
graph LR
    S1["1 · Ingest<br/>HMAC-verified<br/>GitHub webhook"] --> S2["2 · Persist<br/>Durable PostgreSQL outbox<br/>at-least-once + replay dedup"]
    S2 --> S3["3 · Claim<br/>Queue consumer<br/>SKIP LOCKED hand-off"]
    S3 --> S4["4 · Slice & Scrub<br/>Tail 300 KB · ANSI strip<br/>SecretScrubber redaction"]
    S4 --> S5["5 · Fingerprint<br/>Canonical SHA-256<br/>signature normalization"]
    S5 --> S6["6 · Score<br/>Bayesian flakiness<br/>across retries & branches"]
    S6 --> S7["7 · Diagnose<br/>Multi-provider AI gateway<br/>+ Zod-validated output"]
    S7 --> S8["8 · Report<br/>Sticky PR comment<br/>with actionable fix"]

    classDef stage fill:#fff1f2,stroke:#f43f5e,stroke-width:1px,color:#111827;
    class S1,S2,S3,S4,S5,S6,S7,S8 stage;
```

Terminal failures land in `hopper_job_dead_letters` instead of disappearing.

> **Platform:** Cloudflare Workers (`cloudflare:node`) + Workers Static Assets · Express 4 · Vite 5 + React 19 · PostgreSQL 16 + `pgvector` (Hyperdrive) · AI gateway (Groq, NVIDIA NIM, Claude, OpenAI, deterministic mock).
> **No Redis. No BullMQ.** (`vercel.json` retained strictly as a rollback artifact.)

---

## Repository Layout

```text
backend/            Express API (`src/server`), Cloudflare Worker (`src/worker.ts`),
                    diagnosis engine (`src/engine`), durable queue + Cron/Queue bridges (`src/queue`), workers, CLI
  supabase/migrations/   Forward-only SQL, 0001–0016
  tests/            Vitest suites
frontend/           Vite + React 19 SPA (`src/app`, `src/features`, `public/_headers`)
  e2e/              Playwright suites + committed visual baselines
  src/styles/fonts/ Self-hosted Inter / JetBrains Mono (deterministic screenshots)
scripts/local/      Dev orchestrator, infra, doctor, status/stop
docs/               Canonical product, architecture, migration, security, audit docs
wrangler.jsonc      Unified Cloudflare Worker + Static Assets deployment config
```

---

## Project Status

Phases 1–4 are complete. Phase 5 (production accounts and live SaaS launch) is blocked on external provider accounts, not on application code. See [`docs/project/CURRENT_STATE.md`](docs/project/CURRENT_STATE.md) and the audit programme in [`docs/audit/`](docs/audit/).

| | Phase | Status |
|---|---|---|
| ✅ | Phase 1 — Local Engine Baseline & Core Moat | **Completed** |
| ✅ | Phase 2 — Vercel Platform & Outbox Migration | **Completed** |
| ✅ | Phase 3 — Multi-Provider Agentic AI Gateway | **Completed** |
| ✅ | Phase 4 — Consolidation & Single-Agent Governance | **Completed** |
| ⏳ | Phase 5 — Production Accounts & Live SaaS Launch | **Next — blocked on accounts** |
| ✨ | Phase 6 — Auto-Fix PRs & Ecosystem Expansion | **Future** |

**Release posture:** the local verification ladder is green. GitHub Actions runs the same ladder on every push (quality gate, Playwright end-to-end, migration idempotency, Vercel config, secret/dependency audit); the end-to-end job had been red on stale visual baselines and is fixed at the source (self-hosted fonts); all five jobs are green on `main` (`6c6db25`, run 47489981989; `38fe7d8`, run 47490184064). Production deployment, backup/restore and live GitHub/Stripe/provider runs are **not verified**. The audit verdict is "not production-ready" until the P1 gates in [`docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md`](docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md) are closed. This README does not claim otherwise.

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20`
- **Docker** & **Docker Compose** (local PostgreSQL 16 + `pgvector`)
- **npm** 7+ (workspaces; ships with Node.js 20)

### 1. Clone & Install
```bash
git clone https://github.com/johan-droid/Hopper.git
cd Hopper
npm install
```

### 2. Configure Environment
```bash
cp .env.example backend/.env
cp frontend/.env.example frontend/.env   # optional: Supabase auth only
```
*(Defaults run offline against local PostgreSQL with deterministic Mock AI. The frontend reads `NEXT_PUBLIC_SUPABASE_*` first and still accepts the `VITE_SUPABASE_*` aliases in this template.)*

### 3. Start Database & Run Preflight
```bash
npm run infra:up    # PostgreSQL 16 + pgvector container
npm run doctor      # Node, deps, config, database, retired-artifact guards
npm run migrate     # Forward-only migrations 0001–0016
```

### 4. Launch the Development Stack
```bash
npm run dev
```

- **Frontend:** <http://localhost:5173>
- **API:** <http://localhost:3000>
- **Health:** <http://localhost:3000/api/health>

Stop everything with `npm run stop`; inspect ports with `npm run status`.

---

## Developer Scripts

| Command | Description |
|---|---|
| `npm run dev` | Full-stack orchestrator (API + worker + Vite frontend) |
| `npm run dev:backend` | Express API only (`tsx watch`) |
| `npm run dev:frontend` | Vite frontend only |
| `npm run dev:worker` | Local durable queue worker |
| `npm run cf:dev` | Unified Cloudflare Worker + Static Assets (`wrangler dev`) |
| `npm run cf:dry-run` | Full build + Wrangler Worker dry-run bundle validation |
| `npm run status` / `npm run stop` | Inspect / terminate Hopper processes |
| `npm run doctor` | Environment and configuration health audit |
| `npm run infra:up` / `infra:down` / `infra:reset` | Manage the PostgreSQL 16 + pgvector container |
| `npm run migrate` | Apply pending migrations |
| `npm run lint` / `npm run typecheck` | Strict TypeScript across both workspaces |
| `npm test` | Backend Vitest suites |
| `npm run test:frontend` | Frontend Vitest suites |
| `npm --prefix frontend run test:e2e` | Playwright suite (desktop + mobile, production build) |
| `cd frontend && npx playwright test --update-snapshots=all` | Rewrite visual baselines after an intentional visual change. Bare `--update-snapshots` is missing-only on Playwright 1.65 |
| `npm run build` | Backend (`tsup` + `build:worker`) + frontend (`vite build`) |
| `npm --prefix backend run simulate -- -s timeout` | Offline CI failure simulation (`jest`, `timeout`, `oom`) |
| `npm --prefix backend run lifecycle` | 8-stage automated SDLC lifecycle |

---

## Verification Ledger

Results from the December 5, 2026 audit run on `main`:

| Gate | Command | Result |
|---|---|---|
| Type-check | `npm run lint` | ✅ clean (backend + frontend) |
| Backend tests | `npm test` | ✅ 48 files / 347 tests |
| Frontend tests | `npm run test:frontend` | ✅ 6 files / 52 tests |
| Browser e2e | `npx playwright test` (`frontend/`) | ✅ 60 scenarios: 59 passed, 1 skipped, 0 failed |
| Production build | `npm run build` | ✅ backend `tsup` + Next.js 16.5 build |
| Migration idempotency | `npm run migrate` ×2 | ✅ both pass |
| Environment preflight | `npm run doctor` | ✅ 15 passed, 4 expected warnings |
| Dependency audit | `npm audit --omit=dev --audit-level=high` | ✅ exit 0 (2 moderate) |
| RLS probes | `SET ROLE anon` against local PostgreSQL | ✅ denied (`42501`) on every public table |
| GitHub Actions | `.github/workflows/ci.yml` | ✅ all 5 jobs green — quality gate, Playwright, migration validation, Vercel config, security gate (`6c6db25`, run 47489981989; `38fe7d8`, run 47490184064) |

Coverage is reported by `npm --prefix backend run test -- --coverage` but is **not** enforced by a numeric threshold in `backend/vitest.config.ts`. Do not treat a coverage percentage as a gate until one is configured.

Screenshots are host-independent: Inter and JetBrains Mono are self-hosted through `next/font/local` (`frontend/src/styles/fonts/`), so local, CI and production render identical metrics. The visual spec also waits for `document.fonts.ready` before capturing.

What is **not** verified: preview/production deployment, live GitHub App webhooks, live Stripe webhooks, live AI-provider calls, backup restore, and screen-reader behaviour.

---

## Authoritative Documentation

- 📖 [Product Vision](docs/product/VISION.md)
- 🏛️ [System Overview](docs/architecture/SYSTEM_OVERVIEW.md)
- ⚙️ [Architecture](docs/architecture/ARCHITECTURE.md)
- 🗄️ [Data Model](docs/architecture/DATA_MODEL.md) — 24 tables, migrations 0001–0016
- 🔌 [Integrations](docs/architecture/INTEGRATIONS.md)
- 🤖 [AI Gateway](docs/architecture/AI_GATEWAY.md)
- 🚀 [Getting Started](docs/development/GETTING_STARTED.md)
- 📏 [Development Guidelines](docs/development/DEVELOPMENT_GUIDELINES.md)
- 🧪 [Testing Strategy](docs/development/TESTING.md)
- 🤝 [Contributing](docs/development/CONTRIBUTING.md)
- 📊 [Current State](docs/project/CURRENT_STATE.md)
- 🗺️ [Roadmap](docs/project/ROADMAP.md)
- 📋 [Tasks & Gaps](docs/project/TASKS_AND_GAPS.md)
- ⚠️ [Known Issues](docs/project/KNOWN_ISSUES.md)
- 🔒 [Security Overview](docs/security/SECURITY_OVERVIEW.md)
- 📑 [ADR Index](docs/decisions/ADR_INDEX.md)

### Audit & design reports (December 2026)

- 🔍 [Complete Application Audit](docs/audit/COMPLETE_APPLICATION_AUDIT.md)
- 🗄️ [Database Maturity Audit](docs/audit/DATABASE_MATURITY_AUDIT.md)
- 🔐 [Security Audit](docs/audit/SECURITY_AUDIT.md)
- ♿ [Frontend / UX / Accessibility Audit](docs/audit/FRONTEND_UX_ACCESSIBILITY_AUDIT.md)
- 🧭 [Engineering Maturity & Implementation Plan](docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md)
- 🎬 [Motion System](docs/design/HOPPER_MOTION_SYSTEM.md) · [Motion Audit](docs/design/MOTION_IMPLEMENTATION_AUDIT.md) · [Motion Verification](docs/design/MOTION_VERIFICATION_REPORT.md)
- 🎨 [Design System](docs/design/HOPPER_DESIGN_SYSTEM.md)

---

## License

Apache License 2.0 — see [`LICENSE`](LICENSE).
