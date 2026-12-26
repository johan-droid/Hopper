# 01 — Start Here: Developer Orientation

Welcome to the Hopper codebase. If this is your first hour in the repository, read this page first so you know what Hopper is, how it is organized, and what to read next.

---

## 1. What Problem Hopper Solves

When a GitHub Actions workflow job fails, developers often spend 10–30 minutes opening multi-megabyte raw logs, hunting past ANSI color codes and setup boilerplate to find the actual assertion or timeout, guessing whether the failure is deterministic or flaky, and writing a fix.

**Hopper automates that triage loop:**
1. **Receives** signed GitHub Actions `workflow_job` / `workflow_run` webhooks (`POST /api/webhooks/github`) or user-pasted CI logs (`POST /api/diagnose/adhoc`).
2. **Persists** webhook events reliably into a PostgreSQL job queue (`hopper_job_queue`) with HMAC verification and replay deduplication.
3. **Normalizes & scrubs** raw logs by bounding tail length, stripping ANSI escape codes, and redacting credentials (`SecretScrubber`) before storing anything in PostgreSQL or sending text to an LLM.
4. **Fingerprints & scores** failures with a deterministic SHA-256 signature (`computeFailureSignature`) and a `2–99` additive flakiness heuristic (`assessFlakinessHeuristic`), avoiding noisy false-precision statistics.
5. **Diagnoses** root cause with `AiGateway` (Groq primary, NVIDIA NIM secondary, optional opt-in Anthropic/OpenAI, or deterministic offline fallback).
6. **Publishes** one updating ("sticky") pull-request comment (`upsertPrStickyComment`) instead of spamming multiple comments per commit.

> **Product Model:** Hopper is currently completely **free to use**. Stripe billing columns (`0026_remove_payment_columns.sql`) and commercial quota columns (`0028_drop_commercial_quota_columns.sql`) were permanently removed.

---

## 2. Three Mental Models That Explain 90% of Hopper

1. **PostgreSQL is the Backbone:** Hopper intentionally does **not** use Redis, BullMQ, RabbitMQ, or Cloudflare Workers. PostgreSQL (`backend/supabase/migrations/0001`–`0034`) stores relational data, `pgvector` embeddings (`vector(1536)`), durable queue jobs (`hopper_job_queue`), distributed leases (`hopper_diagnosis_locks`), webhook dedup claims (`hopper_webhook_deliveries`), and rate limits (`hopper_rate_limits`).
2. **Reactive Analysis (No Code Execution Sandbox):** Hopper never clones or executes user code in containers. It analyzes CI failure logs and metadata received passively from GitHub webhooks/APIs or pasted into the UI.
3. **Strict Tenant Isolation:** Every repository belongs to an `organization` (GitHub App installation), which links to a `workspace` (`0007_link_workspace_organizations.sql`). Backend routes enforce workspace membership via `canAccessWorkspace` / `requireWorkspaceRole`, backed by Row-Level Security (RLS) in PostgreSQL.

---

## 3. Reading Paths by Goal

| If you are trying to... | Start with |
|---|---|
| Run the app locally right now | [FIRST_DAY_GUIDE.md](FIRST_DAY_GUIDE.md) -> [12_LOCAL_DEVELOPMENT_GUIDE.md](12_LOCAL_DEVELOPMENT_GUIDE.md) |
| Understand overall architecture | [02_APPLICATION_OVERVIEW.md](02_APPLICATION_OVERVIEW.md) -> [04_SYSTEM_ARCHITECTURE.md](04_SYSTEM_ARCHITECTURE.md) |
| Work on a UI page or React hook | [06_FRONTEND_DEVELOPER_GUIDE.md](06_FRONTEND_DEVELOPER_GUIDE.md) |
| Add or debug an API endpoint | [05_COMPLETE_REQUEST_LIFECYCLE.md](05_COMPLETE_REQUEST_LIFECYCLE.md) -> [07_BACKEND_DEVELOPER_GUIDE.md](07_BACKEND_DEVELOPER_GUIDE.md) |
| Debug log parsing, fingerprints, or AI | [08_SCANNER_AND_DIAGNOSIS_GUIDE.md](08_SCANNER_AND_DIAGNOSIS_GUIDE.md) -> [11_AI_AND_INTELLIGENCE_GUIDE.md](11_AI_AND_INTELLIGENCE_GUIDE.md) |
| Change database tables | [09_DATABASE_AND_DATA_FLOW.md](09_DATABASE_AND_DATA_FLOW.md) |
| Fix OAuth, GitHub sync, or webhooks | [10_GITHUB_AND_EXTERNAL_INTEGRATIONS.md](10_GITHUB_AND_EXTERNAL_INTEGRATIONS.md) |
| Look up a command or file path fast | [QUICK_REFERENCE.md](QUICK_REFERENCE.md) |

---

## 4. Essential Companion Governance Docs

- [AGENTS.md](../../AGENTS.md) — Rules for AI agents and engineering governance (single-agent workflow, `main`-only git delivery, verification ladder).
- [docs/README.md](../README.md) — Full index of architecture specs, ADRs, security reports, and deployment runbooks.
- [docs/project/CURRENT_STATE.md](../project/CURRENT_STATE.md) — Verified current implementation state and known risks.
