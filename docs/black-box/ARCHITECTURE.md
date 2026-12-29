# Black Box 1.0 — Architecture & Compatibility Design

Black Box 1.0 is a thin, versioned internal orchestration boundary (`backend/src/black-box/`) layered over Hopper's existing backend modules. It introduces **no new database tables, no new queue, no new AI provider layer, no new public HTTP route, and no new dependency**.

## 1. Logical Processing Flow Mapping

| # | Logical Stage | Existing Implementation | Ownership | Inputs | Outputs | Dependencies | Failure Behavior | Reuse Decision | Compat Risk |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Event intake | `server/routes/webhooks.ts` (CI), `server/routes/diagnose.ts` (ad-hoc), `queue/consumer.ts` (async) | HTTP routers & queue consumer | HTTP payload / `QueueMessage` | Validated event / `WorkflowJobEventData` | Express, PostgreSQL delivery state | `400`/`401`/`422`/`429`/`503`; fail-closed on DB errors | **Reuse** (do not replace with `IngestionEngine`) | Low |
| 2 | Signature & auth validation | `lib/github/app-auth.ts` (`verifyGitHubWebhookSignature`), `server/middleware/auth.ts` (`requireAuth`), `server/middleware/tenant-access.ts` | Security middleware & GitHub auth | Raw body + HMAC header / JWT | Verified identity / active tenant | `GITHUB_APP_WEBHOOK_SECRET`, JWT secret/key, `hopper_revoked_tokens` | Rejects `401`/`403`; fails closed `503` on revocation DB failure | **Reuse** | Low |
| 3 | Payload normalization | `engine/normalization/normalization.engine.ts` -> `lib/parser/ci-log-pipeline.ts` (`normalizeFailureLog`) | `NormalizationEngine` / parser pipeline | Raw CI log string | `NormalizedEvidence` / `{ scrubbed, sliced, fingerprint }` | Pure CPU (ANSI strip, secret scrub, slice) | Returns empty evidence on empty input; bounds raw log to 600 KB | **Reuse** | Low |
| 4 | Event classification | `BlackBox` input Zod validation (`BlackBoxRequestSchema`) + `diagnosis/deterministic-fallback.ts` / AI `error_category` | Black Box (operation routing) & Diagnosis (error taxonomy) | `BlackBoxRequest` | Operation (`ci_event` / `adhoc_diagnosis`) + `ErrorCategory` | Zod | Invalid request returns `status: 'failed'`, `error.code: 'INVALID_REQUEST'` | **Adapt** (wrap in versioned contract) | Low |
| 5 | Fingerprinting & deduplication | `lib/parser/fingerprinter.ts`, `queue/coordination.ts` (`beginWebhookDelivery`, `claimProcessedEvent`, `acquireDiagnosisLock`), `engine/intelligence/intelligence.engine.ts` | Queue coordination & `IntelligenceEngine` | Job/step/test/snippet, delivery ID, job+attempt key | `signatureHash`, lease tokens, coalesced `reportId` | PostgreSQL (`hopper_webhook_deliveries`, `hopper_processed_events`, `hopper_diagnosis_locks`, `failure_signatures`) | Fail-closed lock acquisition -> `deferred`; duplicate -> `duplicate_ignored` | **Reuse** | Low |
| 6 | Historical analysis | `engine/context/context.engine.ts` (`resolvePipelineContext`), `failure-signature.repository.ts`, `workflow-failure.repository.ts` | `ContextEngine` & DB repositories | `CanonicalCIEvent`, `repoId`, `commitSha` | `PipelineContext`, prior failures, 30d observations | PostgreSQL | Read-only scoped lookups; offline test fallback on non-UUID mocks | **Reuse** | Low |
| 7 | Reliability & flakiness evaluation | `lib/moat/flakiness-engine.ts` (`assessFlakinessHeuristic`, `calculateFlakinessScore`) via `IntelligenceEngine` / ad-hoc adapter | `IntelligenceEngine` / flakiness engine | Counters, snippet, timestamped observations | Score (`2–99` heuristic), classification | Pure CPU | Returns `insufficient_data` when <3 recent observations | **Reuse** | Low |
| 8 | AI-assisted diagnosis | `engine/diagnosis/diagnosis.engine.ts` -> `lib/ai/diagnose.ts` (`synthesizeDiagnosis`) -> `AgentOrchestrator` + `AiGateway` or single-provider runner | `DiagnosisEngine` & AI Gateway | `DiagnosisContext` | `DiagnosisOutput` (schema-validated, grounding-verified) | Groq / NVIDIA NIM / Anthropic / OpenAI / `AiBudgetController` | Explicit fallback (`isFallback: true`, `provider: 'deterministic'`, `fallbackReason`); never fabricates live AI success | **Reuse** | Low |
| 9 | Action generation & external delivery | `engine/integration/integration.engine.ts` -> `lib/github/pr-reporter.ts`, `workers/processors/slack-alert.processor.ts` | `IntegrationEngine` & Slack processor | `DiagnosisOutput`, `reportId`, `prNumber` | Sticky PR comment, Check Run, optional rerun, alert enqueue | GitHub API, `github_publication_attempts`, `hopper_job_queue` | Non-fatal publication warnings surfaced as `completion: 'partial'` | **Reuse** | Low |
| 10 | Persistence & audit recording | `DiagnosticReportRepository`, `WorkflowFailureRepository`, `FailureSignatureRepository`, `lib/telemetry/event-recorder.ts`, `engine/observability/observability.engine.ts` | Repositories & `ObservabilityEngine` | Event, evidence, diagnosis, warnings, stage trace | Persisted rows + structured scrubbed logs + telemetry | PostgreSQL, stdout JSON logs | `ObservabilityEngine` scrubs both sensitive keys and secret string values | **Adapt** (add value scrubbing + stage trace) | Low |

**Missing capabilities (explicitly NOT invented in 1.0):**
- Per-occurrence timestamped pass observation history table (`ISSUE-038`).
- Per-request PostgreSQL RLS tenant session context in Express (`BE-018` / `LIMIT-006`).
- Unified webhook intake replacing `webhooks.ts` via `IngestionEngine` (deferred; see [DECISIONS/0003](./DECISIONS/0003-defer-webhook-ingress-unification.md)).

## 2. Black Box 1.0 Module Topology

```text
Existing Callers (contracts unchanged)
├── POST /api/diagnose/adhoc (routes/diagnose.ts)
├── processWorkflowJob (workers/processors/workflow-job.processor.ts)
│   └── called by: drainQueue (/api/cron/queue-drain, local worker, inline drain) & sync debug webhook
└── (Deferred: CLI hopper.ts / lifecycle.ts, webhooks.ts ingress)

                │
                ▼
backend/src/black-box/
├── contracts.ts    Versioned Zod schemas & types (BlackBoxRequest, BlackBoxResult, etc.)
├── adapters.ts     Thin compatibility adapters over HopperEngine & ad-hoc lib/* helpers
├── black-box.ts    DefaultBlackBox implementing BlackBox.process(request)
└── index.ts        Internal barrel export (also re-exported from backend/src/index.ts)
                │
                ▼
Existing Backend Modules (sources of truth — unchanged behavior)
├── HopperEngine (engine/index.ts) & 8 sub-engines
├── ci-log-pipeline.ts, fingerprinter.ts, flakiness-engine.ts
├── lib/ai/diagnose.ts + lib/ai/gateway/*
├── lib/github/*
├── queue/* (PostgreSQL outbox & coordination)
└── db/repositories/* (PostgreSQL 16/17 + pgvector)
```

## 3. Compatibility Strategy

- Existing callers adopt Black Box 1.0 via the **existing implementation -> compatibility adapter -> Black Box orchestration** pattern.
- Every caller returns its exact pre-existing response shape:
  - `POST /api/diagnose/adhoc` returns the identical JSON payload, headers, auth, rate limit, and telemetry event.
  - `processWorkflowJob` returns the identical `JobDiagnosticResult` shape and preserves matrix-burst lock/coalescing and Slack alert enqueueing.
- Black Box 1.0 is an **internal** interface only; no new public API route is added.

## 4. Architecture Decision Records

See [DECISIONS/](./DECISIONS/):
- [0001-wrap-hopper-engine.md](./DECISIONS/0001-wrap-hopper-engine.md)
- [0002-internal-versioned-contract.md](./DECISIONS/0002-internal-versioned-contract.md)
- [0003-defer-webhook-ingress-unification.md](./DECISIONS/0003-defer-webhook-ingress-unification.md)
