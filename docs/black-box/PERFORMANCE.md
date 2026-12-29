# Black Box 1.0 — Performance & Overhead Analysis

## 1. Baseline Measurements (Measured in This Session)

All timings observed locally on `2026-12-29` (Linux, Node `v24.22.1`, local Docker `pgvector/pgvector:pg16`). **No production latency or throughput numbers were available in this environment.**

| Measurement | Observed Value | Source |
|---|---|---|
| Backend smoke tests (`tests/backend-smoke.test.ts`) | `204ms` (`2` tests in `8ms`) | `npm --prefix backend run test:smoke` |
| Backend full test suite (with local PG) | `35.61s` (`69` files, `546` tests) | `npm --prefix backend run test` |
| Backend build (`tsup` ESM + DTS) | ESM `130ms`, DTS `8.55s` | `npm --prefix backend run build` |
| 50 concurrent requests stress test (`phase14-adversarial.test.ts`) | `p50: 77.55ms \| p95: 82.65ms \| p99: 86.20ms` | Baseline test log (`task-100.log`) |

## 2. Overhead Added by Black Box 1.0

| Operation | Added Work | Network / DB Calls Added |
|---|---|---|
| `BlackBoxRequestSchema.safeParse()` | One in-memory Zod validation per `ci_event` or `adhoc_diagnosis` invocation | **0** |
| Stage trace array + `performance.now()` timings | Tiny in-memory objects (~3 entries per call) | **0** |
| `ObservabilityEngine.sanitizeContext()` | Recursive key/string scrubbing on small structured log objects (bounded depth 5) | **0** |
| Error/warning scrubbing | `scrubSecrets()` only on failure/warning strings (not hot path) | **0** |

No new database round trips, no new HTTP requests, no new serialization layers, and no new caching or unbounded concurrency were introduced.

## 3. Existing Redundancies Identified (Deferred, Not Changed in 1.0)

1. **Duplicate log normalization (`BB-BASE-02`):** When `jobData.rawLog` is present, `processWorkflowJob` calls `normalizeFailureLog` once for the diagnosis lock key, then `HopperEngine.gatherFailureContext` calls `NormalizationEngine.normalizeLogOutput` (which invokes `normalizeFailureLog` again with hardcoded `'normalization'`), and `IntelligenceEngine` recomputes `computeFailureSignature` a third time.
2. **Repeated `ObservabilityEngine` instantiation:** `new HopperEngine(deps)` creates new sub-engine instances per job (lightweight JS objects, no pool allocations).

## 4. Measurement Limitations

- Production request latency, queue backlog depth, and live Groq/NVIDIA NIM latency were **not measured** (no production credentials/traffic access in this session).
- We do **not** claim performance improvements from Black Box 1.0 — the goal is structural coherence with negligible (sub-millisecond in-memory) overhead.
