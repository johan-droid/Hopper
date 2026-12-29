# Black Box 1.0 — Failure Modes & Handling

Black Box 1.0 never converts an error into a silent success. Every failure, degradation, deferral, or partial completion is explicitly represented.

## Failure Mode Matrix

| Failure Mode | Trigger | `BlackBoxResult` | Caller Effect | Retry Safety |
|---|---|---|---|---|
| Invalid Black Box request | Fails `BlackBoxRequestSchema` (missing fields, oversized `rawLog`, wrong `schemaVersion`) | `status: 'failed'`, `completion: 'none'`, `error: { code: 'INVALID_REQUEST', retryable: false }` | No side effects; callers map to permanent failure or `400`. | Safe (no DB/API calls made). |
| Matrix-burst diagnosis lock held | Sibling job diagnosing same `(repoId, commitSha, signatureHash)` | Handled before Black Box in `processWorkflowJob` (`status: 'deferred'` or coalesced `'diagnosed'`). | `handleQueueMessage` releases processed-event claim; `drainQueue` reschedules without consuming an attempt. | Safe (no duplicate LLM call). |
| CI event `HopperEngine` returns `status: 'failed'` | Engine reports explicit failure | `status: 'failed'`, `completion: 'none'`, `error: { code: 'ENGINE_FAILED', retryable: true }` | `processWorkflowJob` preserves existing status handling. | Safe (idempotency claim released on throw; explicit status preserved). |
| Unhandled exception in adapter | DB outage, GitHub 5xx/410, unexpected error | `status: 'failed'`, `completion: 'none'`, `error: { code, message (scrubbed), retryable, stage }` | `processWorkflowJob` rethrows `PermanentJobError` / `TransientRetryableError` / original error so `drainQueue` applies exact existing retry/DLQ semantics! `diagnose.ts` forwards to Express `errorHandlerMiddleware`. | Safe (zero swallowed queue retries or HTTP error codes). |
| AI provider unavailable / quota exceeded / timeout | `synthesizeDiagnosis` falls back to deterministic | `status: 'partial'`, `completion: 'partial'`, `stages` marks `diagnosis` as `'fallback'`, `warnings` includes scrubbed `fallbackReason`. | Diagnosis is returned with `isFallback: true`, `provider: 'deterministic'`; signature cache is **not** poisoned (`HopperEngine.resolveOrSynthesizeDiagnosis`). | Safe. |
| GitHub PR comment / Check Run delivery failed | GitHub API error or rejection | `status: 'partial'`, `completion: 'partial'`, `stages` marks `publication` as `'failed'`, `warnings` includes delivery warnings. | Diagnosis report remains saved in PostgreSQL; `deliveryWarning` surfaced on `JobDiagnosticResult`. | Safe (sticky comment marker prevents duplicates on retry). |
| Missing/expired webhook signature or secret | Handled in `webhooks.ts` before Black Box | Not invoked. | `503` (missing secret), `401` (invalid HMAC), `400` (missing rawBody/delivery header). | Safe. |
| Duplicate webhook delivery or queue job | `hopper_webhook_deliveries` or `hopper_processed_events` | Handled before Black Box. | `200 duplicate_ignored` / `202 duplicate_in_progress` / `duplicate_ignored`. | Safe. |

## Important Design Rule: Exception Propagation

`DefaultBlackBox.process()` returns structured `{ status: 'failed', error }` results to callers so the interface never leaks raw exceptions. Adapters for existing callers (`processWorkflowJob`, `POST /api/diagnose/adhoc`) retain access to the classified error (`cause` / error class) when re-entering `drainQueue` or Express `errorHandlerMiddleware`, preserving:
- `PermanentJobError` -> immediate dead-lettering in `drainQueue`.
- `TransientRetryableError` -> retry with `retryAfterSeconds`.
- `ApiError` -> exact HTTP status code and `{ success: false, error, requestId }` envelope.
