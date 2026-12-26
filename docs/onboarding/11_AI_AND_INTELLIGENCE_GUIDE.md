# 11 — AI & Intelligence Guide

Hopper treats AI as a **strictly bounded, schema-validated, fail-closed enhancement**—never an unconstrained agent or single point of failure. Even when every external LLM provider is offline or misconfigured, Hopper still classifies failures and returns structured deterministic diagnoses.

---

## 1. AI Analysis Lifecycle & Provider Routing (Diagram 8)

```mermaid
flowchart TD
  Call["synthesizeDiagnosisInternal (provider-runner.ts)"]
  Mode{"AI_PROVIDER Setting"}
  Mock["mock / deterministic -> synthesizeDeterministicDiagnosis"]
  Single["anthropic / openai -> Single configured provider + retry"]
  Orch["groq / nvidia-nim / gateway / auto -> AgentOrchestrator.runDiagnosticWorkflow"]
  Stages["Bounded 6-Stage Workflow (max steps, tool calls & deadline AbortController)"]
  GW["AiGateway.execute (gateway.ts)"]
  Privacy["scrubMessages + AiBudgetController reservation ($500 ceiling, $475 cap)"]
  Router["Task & Model Router (task-registry.ts + model-registry.ts)"]
  Resilience["Per-Provider CircuitBreaker + Bulkhead + Backoff Retry"]
  Prov["Groq (Primary) -> NVIDIA NIM (Secondary, optional failover)"]
  Validate["OutputValidator + verifyDiagnosisGrounding (Zod + log line verification)"]
  Fallback["Automatic fallback -> synthesizeDeterministicDiagnosis (isFallback: true)"]

  Call --> Mode
  Mode -->|"mock"| Mock
  Mode -->|"anthropic/openai"| Single --> Validate
  Mode -->|"groq/nvidia-nim/auto"| Orch --> Stages --> GW --> Privacy --> Router --> Resilience --> Prov --> Validate
  Validate -->|"Valid & line-grounded"| Done["Return DiagnosisOutput"]
  Prov -.->|"Timeout / Open Circuit / Quota / Error"| Fallback
  Validate -.->|"Unrepairable schema failure"| Fallback
  Fallback --> Done
```

---

## 2. How the AI Gateway Is Organized (`backend/src/lib/ai/`)

| Component | Source File | What It Does |
|---|---|---|
| **Named AI Tasks** | [`task-registry.ts`](../../backend/src/lib/ai/gateway/task-registry.ts) | Central catalog of every LLM task with complexity tier, priority, prompt builder, and strict Zod output schema. Callers pass task names rather than ad-hoc strings. |
| **Model Registry** | [`model-registry.ts`](../../backend/src/lib/ai/gateway/model-registry.ts) | Records verified capabilities (`json_mode` vs `prompt_only`, tool calling, context window, `productionEligible`) for Groq (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, etc.) and NVIDIA NIM models. |
| **Gateway Runtime** | [`gateway.ts`](../../backend/src/lib/ai/gateway/gateway.ts) | Scrubs messages (`scrubMessages`), enforces timeouts (`AI_REQUEST_TIMEOUT_MS`), manages per-provider `CircuitBreaker` + `Bulkhead`, handles retries/failover, and persists circuit telemetry (`ai_circuit_breakers`, `ai_gateway_requests`). |
| **6-Stage Orchestrator** | [`agent-orchestrator.ts`](../../backend/src/lib/ai/gateway/orchestration/agent-orchestrator.ts) | Runs bounded reasoning stages with an overall `AbortController` deadline (`AI_OVERALL_DEADLINE_MS`), read-only inspection tools only, and strict line-number grounding (`verifyDiagnosisGrounding`). |
| **Prompt Injection Defense** | `diagnosis/prompt-builder.ts` | Treats scrubbed CI logs and commit diffs purely as passive untrusted data blocks, never instructions. |
| **Budget Controller** | [`budget-controller.ts`](../../backend/src/lib/ai/budget-controller.ts) | Row-locked PostgreSQL ACID cost ledger (`ai_budget_ledgers`, `ai_cost_reservations`) enforcing a `$500` monthly ceiling (`$475` admission cap, `$0.015` pre-flight reservations, 120s TTL reconciliation). |
| **Semantic Embeddings** | [`embeddings.ts`](../../backend/src/lib/ai/embeddings.ts) | Generates `1536`-dimensional L2-normalized vectors for `pgvector` clustering; offline deterministic vectors are tracked via `WeakSet` so they are never persisted alongside real provider vectors. |
| **Deterministic Fallback** | `diagnosis/deterministic-fallback.ts` | Pattern-matched rule synthesizer producing valid `DiagnosisOutput` whenever providers are unreachable, timed out, or in `AI_PROVIDER=mock` test mode. |

---

## 3. Verification Without Burning API Credits

- Unit/integration tests and CI always run offline with deterministic mocks (`AI_PROVIDER=mock` or injected gateway adapters).
- Grounding rules guarantee that any `relevant_log_lines` line numbers emitted by an LLM must correspond to actual `[Lxx]` lines present in `cleanedSnippet`.
