# Black Box 1.0 — Incremental Migration & Rollback Plan

Strategy: **Existing implementation -> Compatibility adapter -> Black Box orchestration -> Verified migration.**

## 1. Integration Sequence & Status

| Step | Scope | Change | Rollback |
|---|---|---|---|
| 1 | `backend/src/engine/observability/observability.engine.ts` | Scrub string values and nested keys in `sanitizeContext()`. | Revert single file. |
| 2 | `backend/src/black-box/{contracts,adapters,black-box,index}.ts` + re-export in `backend/src/index.ts` | Add versioned `BlackBox` interface and compatibility adapters reusing `HopperEngine` and `lib/*`. | Delete `backend/src/black-box/` and remove 1 export line from `backend/src/index.ts`. |
| 3 | `backend/src/server/routes/diagnose.ts` (`POST /api/diagnose/adhoc`) | Delegate normalization + flakiness + diagnosis synthesis to `BlackBox.process({ operation: 'adhoc_diagnosis', ... })`, preserving exact HTTP contract, auth, rate limit, org lookup, and telemetry. | Revert `diagnose.ts` to call `normalizeFailureLog`/`calculateFlakinessScore`/`synthesizeDiagnosis` directly. |
| 4 | `backend/src/workers/processors/workflow-job.processor.ts` (`processWorkflowJob`) | Delegate `HopperEngine.processEvent()` execution to `BlackBox.process({ operation: 'ci_event', ... })`, preserving matrix-burst lock/coalescing, Slack alert enqueue, error classes, and `JobDiagnosticResult` contract. | Revert `workflow-job.processor.ts` to call `new HopperEngine(deps).processEvent(...)` directly. |
| 5 | `backend/tests/black-box.test.ts` | Add targeted unit/contract/security/failure-mode tests for Black Box 1.0. | Delete test file. |

## 2. Explicitly Deferred Beyond 1.0

| Item | Reason Deferred |
|---|---|
| Unifying `webhooks.ts` and `IngestionEngine.ingestGitHubWebhook` | `webhooks.ts` is hardened and tested with lease-state dedup and active installation checks; replacing it carries unnecessary ingress regression risk. See [DECISIONS/0003](./DECISIONS/0003-defer-webhook-ingress-unification.md). |
| Fixing empty-log lock key in `processWorkflowJob` (`BB-BASE-02`) | Changing lock-key computation changes matrix-burst lock coalescing semantics; requires dedicated design + integration tests. |
| Removing throwaway fingerprint hash in `NormalizationEngine` (`BB-BASE-02`) | Respecting `ci-log-pipeline.ts` mandatory-entry invariant; optimization is minor compared to I/O/AI latency. |
| Migrating `cli/hopper.ts` and `cli/lifecycle.ts` | Low-risk standalone CLI tools; keep unrelated CLI untouched in 1.0. |
| Persisting per-occurrence pass timestamps (`ISSUE-038`) | Requires additive DB migration; out of scope for no-schema-change consolidation. |
| Express per-request RLS session context (`BE-018`) | Separate security workstream requiring DB transaction scoping across all routes. |
| Fixing non-production mock PR comment success (`BB-BASE-07`) | Existing tests rely on offline simulation; change requires coordinated test fixture update. |

## 3. Database & Queue Impact

- **Migrations added:** None (0).
- **Schema changes:** None.
- **Queue semantics changed:** None. `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_processed_events`, and `hopper_webhook_deliveries` are untouched.
- **Rollback safety:** Every change is pure application-layer TypeScript with zero persistent state format changes. A single `git revert` cleanly restores pre-1.0 behavior.
