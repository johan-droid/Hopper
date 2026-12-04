# Hopper ⚡

**Next-Generation CI/CD Failure Diagnosis Engine & SDLC Lifecycle Runner.**
Hopper ingests failing continuous integration runs, slices and sanitizes raw terminal logs, fingerprints error patterns into a historical cloud moat, scores flakiness across runs, and delivers structured root-cause diagnoses directly to pull requests.

> Named after **Rear Admiral Grace Hopper** — compiler pioneer, programming languages visionary, and finder of the first literal computer bug.

---

## Highlights

- ⚡ **Zero-YAML Setup:** Connects in seconds via GitHub App installation without modifying existing workflow configurations.
- ⏱️ **Sub-15-Second Diagnosis:** Slices 50MB+ CI logs, strips ANSI noise, redacts secrets, and computes root-cause diagnoses before developers context-switch.
- 🛡️ **The Failure Signature Moat:** Hashes normalized stack traces (SHA-256) and clusters them in PostgreSQL with `pgvector` to collapse repeat occurrences and track historical recurrence.
- 🎯 **Bayesian Flakiness Engine:** Differentiates genuine code breakages from non-deterministic flaky test failures across retries, PRs, and branches.
- 🤖 **Zero-Cost & Low-Cost AI Intelligence:** Multi-provider agentic AI gateway powered by **Groq** and **NVIDIA NIM API Catalog** with automatic provider failover, bounded agentic workflows, Anthropic Claude, OpenAI, and deterministic offline mocks.
- 💬 **Sticky Pull-Request Comments:** Continuously updates a single clean comment on GitHub PRs with diagnostic explanations, code fixes, and diffs.
- 🔒 **Zero-Leakage Multi-Tenancy:** Hardened Row-Level Security (RLS) in PostgreSQL 16 enforced under a dedicated unprivileged runtime role.

---

## How It Works — Failure-to-Fix Stage Progression

Every failed CI run travels through eight verified stages:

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

Terminal failures land in `hopper_job_dead_letters` for inspection instead of disappearing.

> **Platform:** Node.js 20+ · Express 4 · Next.js 16 (App Router) + React 19 · PostgreSQL 16 + `pgvector` · Vercel multi-service ingress · Multi-provider AI (Groq, NVIDIA NIM, Claude, OpenAI, deterministic mock).
> **No Redis. No Cloudflare. No BullMQ.**

---

## Project Stage Progression

Roadmap status across the six delivery phases (details in [`docs/project/ROADMAP.md`](docs/project/ROADMAP.md)):

```mermaid
graph LR
    P1["Phase 1<br/>Local Engine Baseline<br/>& Core Moat"] --> P2["Phase 2<br/>Vercel Platform<br/>& Outbox Migration"]
    P2 --> P3["Phase 3<br/>Multi-Provider<br/>Agentic AI Gateway"]
    P3 --> P4["Phase 4<br/>Consolidation &<br/>Single-Agent Governance"]
    P4 --> P5["Phase 5<br/>Production Accounts<br/>& Live SaaS Launch"]
    P5 --> P6["Phase 6<br/>Auto-Fix PRs &<br/>Ecosystem Expansion"]

    classDef done fill:#d1fae5,stroke:#059669,stroke-width:2px,color:#064e3b;
    classDef current fill:#fef3c7,stroke:#d97706,stroke-width:3px,color:#78350f;
    classDef future fill:#f3f4f6,stroke:#9ca3af,stroke-width:1px,color:#6b7280,stroke-dasharray: 5 5;
    class P1,P2,P3 done;
    class P4 current;
    class P5,P6 future;
```

| | Phase | Status |
|---|---|---|
| ✅ | Phase 1 — Local Engine Baseline & Core Moat | **Completed** |
| ✅ | Phase 2 — Vercel Native Platform & Outbox Migration | **Completed** |
| ✅ | Phase 3 — Multi-Provider Agentic AI Gateway | **Completed** |
| 🔄 | Phase 4 — Repository Consolidation & Single-Agent Governance | **Current** |
| ⏳ | Phase 5 — Production Account Provisioning & Live SaaS Launch | **Next** |
| ✨ | Phase 6 — Automated Fix Pull Requests & Ecosystem Expansion | **Future** |

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20.0.0`
- **Docker** & **Docker Compose** (for local PostgreSQL 16 + `pgvector`)
- **npm** `>= 9.0.0`

### 1. Clone & Install
```bash
git clone https://github.com/johan-droid/Hopper.git
cd Hopper
npm install
```

### 2. Configure Environment
```bash
cp .env.example backend/.env
cp frontend/.env.example frontend/.env
```
*(Default settings run offline with local PostgreSQL and deterministic Mock AI.)*

### 3. Start Database & Run Preflight Checks
```bash
npm run infra:up    # Starts PostgreSQL 16 + pgvector container
npm run doctor      # Verifies dependencies, node version, and config
npm run migrate     # Applies forward-only SQL migrations (0001-0014)
```

### 4. Launch Full Development Stack
```bash
npm run dev
```

- **Frontend App:** <http://localhost:5173>
- **API Gateway:** <http://localhost:3000>
- **Health Check:** <http://localhost:3000/api/health>

Stop everything with `npm run stop`; inspect ports/processes with `npm run status`.

---

## Developer Scripts

| Command | Description |
|---|---|
| `npm run dev` | Full-stack development orchestrator (API + worker + Next.js frontend) |
| `npm run dev:backend` | Starts only the Express backend API (`tsx watch`) |
| `npm run dev:frontend` | Starts only the Next.js frontend (`next dev`) |
| `npm run dev:worker` | Starts only the local durable queue worker |
| `npm run status` | Inspects running processes and port allocations |
| `npm run stop` | Cleanly terminates all Hopper-owned child processes |
| `npm run doctor` | Comprehensive environment and configuration health audit |
| `npm run infra:up` / `infra:down` / `infra:reset` | Manage the local PostgreSQL 16 + pgvector container |
| `npm run migrate` | Applies pending database migrations |
| `npm run lint` / `npm run typecheck` | Strict TypeScript compilation across all workspaces |
| `npm test` | Backend Vitest suites (44 test files / 334 tests) |
| `npm run test:frontend` | Frontend Vitest suites (4 test files / 37 tests) |
| `npm --prefix frontend run test:e2e` | Playwright end-to-end suite (28 tests, incl. visual baselines) |
| `npm --prefix backend run test -- --coverage` | Backend suite with coverage report |
| `npm run build` | Compiles production backend (`tsup`) and frontend (`next build`) |
| `npm --prefix backend run simulate -- -s timeout` | Offline CI failure simulation (`timeout`, `assertion`, `oom`) |
| `npm --prefix backend run lifecycle` | Full 8-stage automated SDLC build/test lifecycle |

---

## Testing & Quality Gates

| Gate | Command | Current Result |
|---|---|---|
| Backend unit/integration | `npm test` | ✅ 44 files / 334 tests |
| Frontend unit | `npm run test:frontend` | ✅ 4 files / 37 tests |
| Browser e2e + visual | `npm --prefix frontend run test:e2e` | ✅ 28/28 |
| Line coverage | `npm --prefix backend run test -- --coverage` | ✅ 79.55% (queue 87.67%, auth 93.16%) |
| Type-check / lint | `npm run lint` | ✅ clean |
| Production build | `npm run build` | ✅ tsup + Next.js |
| Migration idempotency | `npm run migrate` ×2 | ✅ both pass |
| Security audit (prod deps) | `npm audit --omit=dev --audit-level=high` | ✅ exit 0 |

Coverage gates: **≥ 75% lines overall, ≥ 85% for `src/queue/` and auth.** The coverage scope excludes dev tooling verified by running it (`src/cli`, `src/lib/ai/evaluation`, `bin`, `src/index.ts`) — see `backend/vitest.config.ts`.

---

## Authoritative Documentation

Detailed technical documentation is organized in the [`docs/`](docs/README.md) directory:

- 📖 **[Product Vision & Philosophy](docs/product/VISION.md):** Mission, value prop, target users, pricing tiers, and non-goals.
- 🏛️ **[System Architecture](docs/architecture/SYSTEM_OVERVIEW.md):** System topology, event lifecycle, and delivery guarantees.
- ⚙️ **[Subsystems & Engine](docs/architecture/ARCHITECTURE.md):** Deep dive into backend API, queue worker, and parser pipelines.
- 🗄️ **[Database Architecture & ERD](docs/architecture/DATA_MODEL.md):** Entity models, migrations 0001-0014, RLS policies, and SQL functions.
- 🔌 **[External Integrations](docs/architecture/INTEGRATIONS.md):** GitHub App, Stripe, Groq, NVIDIA NIM, Vercel, and AI providers.
- 🚀 **[Getting Started](docs/development/GETTING_STARTED.md):** Complete developer onboarding and local setup guide.
- 📏 **[Development Guidelines](docs/development/DEVELOPMENT_GUIDELINES.md):** Coding conventions, API standards, and migration policies.
- 🧪 **[Testing Strategy](docs/development/TESTING.md):** Test suites, adversarial tests, E2E flows, and simulations.
- 🤝 **[Contributing](docs/development/CONTRIBUTING.md):** Branching model, PR checklists, and commit standards.
- 📊 **[Current State Baseline](docs/project/CURRENT_STATE.md):** Verified capabilities, test metrics, and launch blockers.
- 🗺️ **[Phased Roadmap](docs/project/ROADMAP.md):** Completed milestones and future roadmap.
- 📋 **[Tasks & Gap Register](docs/project/TASKS_AND_GAPS.md):** Actionable unfinished tasks and acceptance criteria.
- ⚠️ **[Known Issues](docs/project/KNOWN_ISSUES.md):** Issue tracking register and architectural limitations.
- 🔒 **[Security Architecture](docs/security/SECURITY_OVERVIEW.md):** Threat model, secret scrubbing, and tenant isolation.
- 📑 **[ADR Index](docs/decisions/ADR_INDEX.md):** Architecture Decision Records (ADR-001 through ADR-007).
- 🤖 **[Agent Operating Manual (AGENTS.md)](AGENTS.md):** Mandatory single-agent governance manual.

---

## License

Hopper is licensed under the Apache License, Version 2.0 (see [`LICENSE`](LICENSE)).
