# 02 — Application Overview

This guide explains what Hopper does for end users, how its internal 8-subsystem engine is structured, and which architectures are explicitly **out of scope**.

---

## 1. User-Facing Capabilities

### Automated GitHub Actions Triage
1. Users install the Hopper GitHub App (`hopper-ci-engine`) on their personal GitHub account or organization and sign in via GitHub OAuth (`/api/auth/github`).
2. When a GitHub Actions job or workflow fails, GitHub sends a signed webhook to `POST /api/webhooks/github`.
3. Hopper validates the signature, deduplicates the `X-GitHub-Delivery` header, enqueues a durable PostgreSQL job, fetches and scrubs the job log, classifies/fingerprints the error, evaluates flakiness, generates a structured root-cause diagnosis, persists a `diagnostic_reports` row, and posts or updates a sticky comment on the associated pull request.

### Interactive Web Dashboard (`frontend/`)
Once authenticated, the React workspace shell (`frontend/src/lib/routes.ts`) exposes:
- **Overview (`/app/overview`):** Active workspace summary, repository count, recent failures, recurring failure signatures, and one-click GitHub sync (`useSyncGitHubMutation`).
- **Investigations (`/app/investigations`):** Manual log triage form (submits pasted CI logs to `POST /api/diagnose/adhoc`) and signature deep-dive views.
- **Repositories (`/app/repositories`):** Connected repositories, default branch, failure counts, per-repo sync status (`syncing`, `completed`, `failed`, `reauth_required`), and detail drilldown.
- **Reliability (`/app/trends`):** Flaky signature patterns and longitudinal trends.
- **Pipeline Activity (`/app/activity`) & Failure Detail (`/app/failures/:id`):** Recorded workflow failure runs, commit SHA, branch, PR number, sanitized log slice, and diagnostic evidence.
- **Diagnosis History (`/app/diagnoses`):** Past structured diagnoses, root-cause clues, local repro commands, and token/provider telemetry.
- **Settings, Members, Integrations, Feedback & Security (`/app/settings/*`, `/app/integrations`, `/dashboard/feedback`, `/admin/feedback`):** Workspace management, role administration (owner/admin/developer/viewer), integration status, and private feedback/security disclosure workflows.

---

## 2. The 8-Stage Backend Engine (`backend/src/engine/`)

Inside `backend/src/engine/index.ts`, `HopperEngine` organizes failure analysis into eight cohesive subsystems:

| Stage | Subsystem Class | Primary Responsibility | Source File |
|---|---|---|---|
| B1 | `IngestionEngine` | Verifies webhook HMAC, checks dedup claims & rate limits, maps payload to `CanonicalCIEvent` | [ingestion.engine.ts](../../backend/src/engine/ingestion/ingestion.engine.ts) |
| B2 | `NormalizationEngine` | Strips ANSI codes, scrubs secrets, slices relevant failure window, detects exit code & framework | [normalization.engine.ts](../../backend/src/engine/normalization/normalization.engine.ts) |
| B3 | `ContextEngine` | Upserts tenant `organizations` / `repositories`, looks up same-SHA prior failures, correlates commit diff hunks | [context.engine.ts](../../backend/src/engine/context/context.engine.ts) |
| B4 | `DiagnosisEngine` | Calls `synthesizeDiagnosis` (`AiGateway` + `AgentOrchestrator`, or deterministic fallback) | [diagnosis.engine.ts](../../backend/src/engine/diagnosis/diagnosis.engine.ts) |
| B5 | `IntelligenceEngine` | Computes SHA-256 fingerprint, calculates `2–99` heuristic flakiness score, generates `pgvector` embeddings, manages 6-hour diagnosis cache | [intelligence.engine.ts](../../backend/src/engine/intelligence/intelligence.engine.ts) |
| B6 | `WorkflowEngine` | Enqueues/tracks background work via the PostgreSQL durable job store (`hopper_job_queue`) | [workflow.engine.ts](../../backend/src/engine/workflow/workflow.engine.ts) |
| B7 | `IntegrationEngine` | Updates sticky GitHub PR comments (`upsertPrStickyComment`), check runs, workflow reruns, and Slack notifications | [integration.engine.ts](../../backend/src/engine/integration/integration.engine.ts) |
| B8 | `ObservabilityEngine` | Records structured operational and telemetry events | [observability.engine.ts](../../backend/src/engine/observability/observability.engine.ts) |

> **Important Architectural Nuance:** While `HopperEngine` exposes `this.ingestion` and `this.workflow`, production HTTP webhook ingress routes (`createWebhooksRouter` in `backend/src/server/routes/webhooks.ts`) call signature verification, delivery deduplication, and `enqueueWorkflowJob()` directly so webhooks return `202 Accepted` quickly (<50ms target), and workers then invoke `HopperEngine.processEvent(canonicalEvent)` for stages B2–B5 + B7–B8.

---

## 3. Deliberate Non-Goals & Retired Technologies

To keep Hopper simple and operate cleanly on free-tier infrastructure (Vercel + Supabase PostgreSQL), the following are **intentionally absent**:
- **No Redis or BullMQ:** All queueing, locks, rate limits, and dedup claims live in PostgreSQL. `scripts/ci/check-repo-hygiene.mjs` actively fails CI if `bullmq`, `ioredis`, `@vercel/queue`, or `wrangler` are added back.
- **No Cloudflare Workers / Pages / Wrangler:** Retired permanently; the deployment target is Vercel multi-service (`vercel.json`) backed by Supabase PostgreSQL.
- **No Paid Subscriptions or Stripe:** Billing and quota gates were removed (`tests/free-product.test.ts` enforces this).
- **No Untrusted Code Execution:** Hopper never runs `npm test` on user repositories or boots arbitrary Docker sandboxes from webhook payloads. Every diagnostic artifact treats CI logs strictly as untrusted passive text.
