# Black Box 1.0 — Internal Interface Contract

- **Contract version:** `1.0` (`BLACK_BOX_VERSION = '1.0'`)
- **Visibility:** Internal TypeScript interface (`backend/src/black-box/contracts.ts`, re-exported via `backend/src/index.ts`). No public HTTP route is exposed in 1.0.
- **Validation:** Runtime Zod schemas derived from Hopper's existing `DiagnosisOutputSchema` and `CanonicalCIEvent` fields.

## 1. Core Interface

```ts
export interface BlackBox {
  readonly version: typeof BLACK_BOX_VERSION;
  process(request: BlackBoxRequest): Promise<BlackBoxResult>;
}
```

## 2. Request Contract (`BlackBoxRequest`)

Discriminated union on `operation`, validated with `BlackBoxRequestSchema`:

### Common Envelope Fields

| Field | Type | Required | Purpose |
|---|---|---|---|
| `schemaVersion` | `'1.0'` | Yes | Explicit contract version for forward compatibility. |
| `correlationId` | `string` (1..128) | Yes | Request/job correlation identifier echoed on results and logs. |
| `idempotencyKey` | `string` (1..255) | No | Optional caller idempotency key echoed for traceability (actual durability remains owned by `hopper_job_queue` / `hopper_processed_events`). |

### Operation `'ci_event'`

Executes a normalized CI workflow event through the existing `HopperEngine`:

| Field | Type | Source |
|---|---|---|
| `event` | `CanonicalCIEvent` (Zod-validated shape) | Derived from `backend/src/engine/types.ts` |
| `rawLog` | `string` (max 1,000,000 chars, optional) | Matches `WorkflowJobEventSchema` bound |
| `modifiedFiles` | `string[]` (max 200 items, max 1024 chars each, optional) | Matches `WorkflowJobEventSchema` bound |

### Operation `'adhoc_diagnosis'`

Executes ad-hoc developer/CLI log diagnosis using existing `normalizeFailureLog`, `calculateFlakinessScore`, and `synthesizeDiagnosis`:

| Field | Type | Constraints |
|---|---|---|
| `rawLog` | `string` | Non-empty, max `500_000` chars (matches `POST /api/diagnose/adhoc` limit). |
| `jobName` | `string` | Optional, defaults to `'build'`, max 100 chars. |
| `stepName` | `string` | Optional, defaults to `'test'`, max 100 chars. |
| `modifiedFiles` | `string[]` | Optional, max 50 items, max 1024 chars each. |
| `organizationId` | `string` | Optional tenant org ID for AI budget scoping. |
| `workflowName` | `string` | Optional, defaults to `'Adhoc Diagnostic'`. |
| `commitSha` | `string` | Optional, defaults to `'0'.repeat(40)`. |

## 3. Response Contract (`BlackBoxResult`)

| Field | Type | Meaning |
|---|---|---|
| `schemaVersion` | `'1.0'` | Matches contract version. |
| `operation` | `'ci_event' \| 'adhoc_diagnosis'` | Echoed operation (or `'unknown'` on unparseable request). |
| `correlationId` | `string` | Echoed or fallback `'unknown'` correlation identifier. |
| `idempotencyKey` | `string \| undefined` | Echoed when supplied. |
| `status` | `'complete' \| 'partial' \| 'skipped' \| 'deferred' \| 'duplicate_ignored' \| 'failed'` | Authoritative processing outcome. |
| `completion` | `'complete' \| 'partial' \| 'none'` | Explicit distinction between full completion, degraded/partial completion, and no completion. |
| `durationMs` | `number` | Non-negative end-to-end execution duration. |
| `reason` | `string \| undefined` | Scrubbed human-readable reason (skip, deferral, or warning summary). |
| `evidence` | `BlackBoxEvidenceRef[]` | Structured references (`signature_hash`, `failure_id`, `report_id`, `github_pr_comment`, `log_snippet`). Never contains secrets or raw DB rows. |
| `stages` | `BlackBoxStageOutcome[]` | Per-stage trace (`stage`, `status`: `'ok' \| 'fallback' \| 'skipped' \| 'deferred' \| 'failed'`, `durationMs`, optional scrubbed `detail`). |
| `warnings` | `string[]` | Scrubbed non-fatal warnings (delivery warnings, AI fallback). |
| `error` | `BlackBoxError \| undefined` | Present when `status === 'failed'`: `{ code, message, retryable, stage? }`. |
| `payload` | `CiEventOutput \| AdhocDiagnosisOutput \| undefined` | Operation-specific typed payload derived from existing Hopper outputs. |

### Completion Semantics

| Condition | `status` | `completion` |
|---|---|---|
| Full CI diagnosis with live/cached AI and zero delivery warnings | `'complete'` | `'complete'` |
| CI diagnosis succeeded, **but** AI fell back to deterministic OR `deliveryWarnings` is non-empty | `'partial'` | `'partial'` |
| Retry-pass event updated flakiness score | `'complete'` | `'complete'` |
| Ad-hoc diagnosis with live AI | `'complete'` | `'complete'` |
| Ad-hoc diagnosis using deterministic fallback (`isFallback: true` or `provider === 'deterministic'`) | `'partial'` | `'partial'` |
| Success event with no prior failures | `'skipped'` | `'none'` |
| Unhandled exception or invalid input | `'failed'` | `'none'` |

## 4. What Black Box Never Exposes

- Raw PostgreSQL row objects (only typed IDs/hashes/summaries).
- Credentials, API keys, JWTs, webhook secrets, installation tokens, or raw provider HTTP payloads.
- Fabricated live AI results (deterministic fallback always marks `isFallback: true` and `completion: 'partial'`).
