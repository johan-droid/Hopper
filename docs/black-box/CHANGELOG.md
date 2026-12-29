# Black Box 1.0 — Changelog

## 1.0.0 — 2026-12-29

### Added
- `backend/src/black-box/contracts.ts` — Versioned internal `BlackBox` interface (`schemaVersion: '1.0'`), Zod request schemas (`ci_event`, `adhoc_diagnosis`), result/stage/evidence/error contracts.
- `backend/src/black-box/adapters.ts` — Thin compatibility adapters wrapping existing `HopperEngine`, `normalizeFailureLog`, `calculateFlakinessScore`, and `synthesizeDiagnosis`.
- `backend/src/black-box/black-box.ts` — `DefaultBlackBox` and `createBlackBox` with validation, completion/partial semantics, secret-scrubbed error handling, separated `cause` propagation, and `ObservabilityEngine` logging.
- `backend/src/black-box/index.ts` — Internal barrel export (re-exported from `backend/src/index.ts`).
- `backend/tests/black-box.test.ts` — 8 targeted regression tests covering contracts, partial/complete semantics, fallback honesty, secret scrubbing, and error classification.
- `docs/black-box/` — Baseline, architecture, contract, security, failure modes, migration plan, performance, test report, ADRs, and changelog.

### Changed
- `backend/src/engine/observability/observability.engine.ts` — Recursively scrub secret literals inside messages, string values, and nested objects (depth-bounded), while preserving non-secret correlation keys (`idempotencyKey`, `partitionKey`, `scopeKey`).
- `backend/src/server/routes/diagnose.ts` — Routed `POST /api/diagnose/adhoc` core execution through `BlackBox` (`adhoc_diagnosis`) with zero change to HTTP contract, auth, rate limiting, tenant org lookup, or telemetry.
- `backend/src/workers/processors/workflow-job.processor.ts` — Routed `processWorkflowJob` engine execution through `BlackBox` (`ci_event`) with zero change to matrix-burst locking, coalescing, Slack alert enqueueing, error classes, or `JobDiagnosticResult` contract.
- `backend/src/index.ts` — Re-exported `./black-box/index.js`.

### Unchanged / Preserved
- Database schema & migrations (`0001`–`0034`).
- Durable PostgreSQL outbox (`hopper_job_queue`, `hopper_job_dead_letters`, `hopper_processed_events`).
- `server/routes/webhooks.ts` HMAC verification, delivery lease state machine, and enqueue flow.
- AI Gateway, `QuotaManager`, and `AiBudgetController`.
- Frontend code, API endpoints, and dependencies.
