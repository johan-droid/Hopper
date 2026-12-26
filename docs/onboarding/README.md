# Hopper — Developer Onboarding Tour (`docs/onboarding/`)

Welcome to **Hopper**. This directory is a progressive, start-to-finish engineering tour designed so a junior-to-mid-level engineer can clone the repository, understand every subsystem, trace real execution paths from UI click to PostgreSQL and back, run tests locally, and ship safe changes.

> **Source of Truth Rule:** Every file path, route, database table, and command in these guides was verified against the live codebase. If code and docs ever diverge, inspect the linked source file and update the doc in the same change.

---

## Recommended Reading Order

| # | Document | Purpose |
|---|---|---|
| 01 | [01_START_HERE.md](01_START_HERE.md) | 5-minute orientation, problem statement, reading paths by role |
| 02 | [02_APPLICATION_OVERVIEW.md](02_APPLICATION_OVERVIEW.md) | Product capabilities, 8-stage pipeline, non-goals, free product model |
| 03 | [03_PROJECT_STRUCTURE.md](03_PROJECT_STRUCTURE.md) | Directory map, workspace packages, what lives where (and what does not) |
| 04 | [04_SYSTEM_ARCHITECTURE.md](04_SYSTEM_ARCHITECTURE.md) | Runtime topology, trust boundaries, Vercel multi-service deployment (**2 Mermaid diagrams**) |
| 05 | [05_COMPLETE_REQUEST_LIFECYCLE.md](05_COMPLETE_REQUEST_LIFECYCLE.md) | Step-by-step HTTP request flow & CI webhook ingestion (**2 Mermaid diagrams**) |
| 06 | [06_FRONTEND_DEVELOPER_GUIDE.md](06_FRONTEND_DEVELOPER_GUIDE.md) | Next.js 16 + React Router shell, auth/workspace providers, TanStack Query hooks |
| 07 | [07_BACKEND_DEVELOPER_GUIDE.md](07_BACKEND_DEVELOPER_GUIDE.md) | Express 4 middleware chain, routes, RBAC, PostgreSQL outbox (**1 Mermaid diagram**) |
| 08 | [08_SCANNER_AND_DIAGNOSIS_GUIDE.md](08_SCANNER_AND_DIAGNOSIS_GUIDE.md) | Log ingestion, slicing, secret scrubbing, fingerprinting, flakiness (**1 Mermaid diagram**) |
| 09 | [09_DATABASE_AND_DATA_FLOW.md](09_DATABASE_AND_DATA_FLOW.md) | PostgreSQL 16/17 + pgvector, migrations `0001`–`0034`, RLS & ERD (**1 Mermaid diagram**) |
| 10 | [10_GITHUB_AND_EXTERNAL_INTEGRATIONS.md](10_GITHUB_AND_EXTERNAL_INTEGRATIONS.md) | GitHub OAuth, App JWTs, async repo sync, HMAC webhooks, PR comments (**2 Mermaid diagrams**) |
| 11 | [11_AI_AND_INTELLIGENCE_GUIDE.md](11_AI_AND_INTELLIGENCE_GUIDE.md) | `AiGateway`, 6-stage `AgentOrchestrator`, Groq/NVIDIA NIM, deterministic fallback (**1 Mermaid diagram**) |
| 12 | [12_LOCAL_DEVELOPMENT_GUIDE.md](12_LOCAL_DEVELOPMENT_GUIDE.md) | Environment setup, Docker Postgres, dev/prod scripts, test suites |
| 13 | [13_DEBUGGING_AND_TROUBLESHOOTING.md](13_DEBUGGING_AND_TROUBLESHOOTING.md) | Symptom-based diagnosis runbook for OAuth, sync, queues, DB, and builds |
| 14 | [14_CONTRIBUTION_GUIDE.md](14_CONTRIBUTION_GUIDE.md) | `main`-only git workflow, coding standards, PR/verification checklist |
| 15 | [15_GLOSSARY.md](15_GLOSSARY.md) | Plain-English definitions of Hopper concepts and acronyms |

### Companion Quick Guides
- [FIRST_DAY_GUIDE.md](FIRST_DAY_GUIDE.md) — Step-by-step first-day setup and codebase walkthrough exercises.
- [QUICK_REFERENCE.md](QUICK_REFERENCE.md) — One-page cheat sheet of commands, ports, env vars, routes, and core files.
