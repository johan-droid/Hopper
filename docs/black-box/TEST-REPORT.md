# Black Box 1.0 — Verification & Test Report

Verified on `2026-12-29` against repository HEAD `3c8484d` (`main`, uncommitted working tree changes listed below).

## 1. Environment

- OS: Linux
- Node.js: `v24.22.1`
- npm: `12.2.3`
- Database: local Docker container `hopper-postgres` (`pgvector/pgvector:pg16`) with migrations `0001`–`0034` applied.
- AI provider: offline/deterministic/mocked in unit tests (no live external provider credentials used).

## 2. Passed Checks

| Stage | Command | Result | Duration / Notes |
|---|---|---|---|
| Baseline smoke | `npm --prefix backend run test:smoke` | **PASSED** (`1` file, `2/2` tests) | `204ms` |
| Baseline lint | `npm --prefix backend run lint` | **PASSED** (exit `0`) | Zero TypeScript errors |
| Baseline build | `npm --prefix backend run build` | **PASSED** (exit `0`) | ESM `130ms`, DTS `8.55s` |
| Baseline full backend suite (with PG) | `npm --prefix backend run test` | **PASSED** (`69/69` files, `546/546` tests, `0` failed, `0` skipped) | `35.61s` |
| Post-change focused suite | `vitest run tests/black-box.test.ts tests/workflow-processor.test.ts tests/adhoc-auth.test.ts tests/workspace-org-bridge.test.ts tests/engine-diagnosis.test.ts` | **PASSED** (`5/5` files, `21/21` tests) | `1.20s` (run prior to `SAFE_KEY_ALLOWLIST` fix; re-verified inside full suite below) |
| Post-change lint | `npm --prefix backend run lint` | **PASSED** (exit `0`) | Zero TypeScript errors |
| Post-change full backend suite (with PG) | `npm --prefix backend run test` | **PASSED** (`70/70` files, `554/554` tests, `0` failed, `0` skipped) | `35.98s` (`+1` file / `+8` tests in `tests/black-box.test.ts`) |
| Post-change build | `npm --prefix backend run build` | **PASSED** (exit `0`) | ESM `131ms`, DTS `9.06s` |
| Diff integrity | `git diff --check` | **PASSED** (exit `0`) | Clean whitespace/markers |

## 3. Failed (Pre-Existing Environment Run)

| Command | Result | Reason |
|---|---|---|
| Baseline `npm --prefix backend run test` (before starting local `hopper-postgres`) | **FAILED** (`35` failed files / `34` passed; `75` failed / `349` passed / `122` skipped) | Local PostgreSQL container was stopped; DB-dependent tests returned fail-closed `503` / `deferred`. Resolved by starting `hopper-postgres` and running `npm --prefix backend run migrate`. |

## 4. Not Run / Out of Scope

- `npm run test:frontend` — **Not run** (no frontend files or HTTP contracts changed).
- `npm --prefix frontend run test:e2e` (Playwright) — **Not run** (no frontend or API contract changes).
- `npm --prefix backend run lifecycle` — **Not run**.
- Live production smoke / external GitHub webhook delivery / live Groq & NVIDIA NIM calls — **Not run** (no production credentials, no deployment authorization).

## 5. Coverage Summary for `backend/tests/black-box.test.ts`

1. Rejects invalid `schemaVersion` and oversized `rawLog` (`>500_000`) with `INVALID_REQUEST` (`retryable: false`, `completion: 'none'`), zero adapter invocation.
2. Marks `ci_event` `complete` with `evidence` references (`signature_hash`, `failure_id`, `report_id`) and echoed `correlationId`/`idempotencyKey`.
3. Marks `ci_event` `partial` on deterministic AI fallback or GitHub publication warnings, scrubbing leaked tokens from warnings.
4. Keeps cached signature diagnosis (`cache:signature_moat`) classified as `complete`.
5. Maps engine `skipped` and `failed` statuses accurately.
6. Distinguishes live AI (`complete`, `source: 'ai'`) from deterministic fallback (`partial`, `source: 'fallback'`) in `adhoc_diagnosis`.
7. Classifies `PermanentJobError` (`retryable: false`) vs `TransientRetryableError` (`retryable: true`), scrubs secrets from `error.message`, and isolates original thrown `cause` for queue/HTTP propagation.
8. Verifies `ObservabilityEngine` redacts secret literals in messages, string values, and nested sensitive keys while preserving `idempotencyKey`.

## 6. Issues Found and Fixed During Verification

- Initial `tsc --noEmit` flagged `BlackBoxExecutionOutcome<TPayload = BlackBoxResult['payload']>` mismatch (`BlackBoxPayload | undefined` vs `BlackBoxPayload`); fixed to default `TPayload = BlackBoxPayload`.
- Log inspection during focused tests caught `ObservabilityEngine` over-redacting `idempotencyKey` (because its name contains `key`); added `SAFE_KEY_ALLOWLIST` for `idempotencykey`, `partitionkey`, and `scopekey` while keeping string-value `scrubSecrets()` active on all keys.
