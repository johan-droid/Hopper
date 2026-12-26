# 08 — Scanner, Log Parser & Diagnosis Guide

> **Core Reality:** Hopper does **not** scan source code by cloning repositories or executing tests in containers. Instead, it "scans" CI/CD failures by fetching raw GitHub Actions job logs (or accepting pasted logs in Investigations), normalizing and scrubbing them safely, fingerprinting error structures, scoring flakiness, and synthesizing grounded diagnoses.

---

## 1. End-to-End Diagnostic Pipeline (Diagram 7)

```mermaid
flowchart TD
  Raw["Raw GitHub Actions Job Log or Pasted Ad-hoc Log"]
  Cap["boundRawLog (cap >600KB -> keep leading 150KB + tail 450KB)"]
  ANSI["stripAnsiAndRunnerNoise (ansi-stripper.ts)"]
  Scrub["scrubSecrets (secret-scrubber.ts -> redact AWS/GitHub/AI/DB/JWT tokens)"]
  Slice["sliceFailedStepLog (log-slicer.ts -> extract tail 300KB window, line numbers, exit code, framework, testId)"]
  Hash["computeFailureSignature (fingerprinter.ts -> Structural Hash + Normalized SHA-256 signatureHash)"]
  Flaky["assessFlakinessHeuristic (flakiness-engine.ts -> 2-99 additive score + insufficient_data vs infra_transient vs flaky vs deterministic)"]
  Cache{"6h Cache Hit in failure_signatures?"}
  Reuse["Reuse cached_root_cause & cached_next_check (zero LLM cost)"]
  AI["DiagnosisEngine -> AgentOrchestrator / AiGateway (Grounded JSON + [Lxx] line verification)"]
  Persist["Save workflow_failures, update failure_signatures counters, save diagnostic_reports"]
  Publish["Render sticky PR comment (upsertPrStickyComment) + Check Run"]

  Raw --> Cap --> ANSI --> Scrub --> Slice --> Hash --> Flaky --> Cache
  Cache -->|"Yes"| Reuse --> Persist
  Cache -->|"No"| AI --> Persist
  Persist --> Publish
```

---

## 2. Deep Dive into Each Processing Stage

### A. Bounded Normalization & Secret Scrubbing
Entrypoint: [`normalizeFailureLog()`](../../backend/src/lib/parser/ci-log-pipeline.ts)
1. **CPU/Memory Protection (`boundRawLog`):** Logs exceeding `600,000` characters are bounded before regex execution so giant logs never stall Node's event loop.
2. **ANSI & GitHub Noise Removal (`stripAnsiAndRunnerNoise`):** Removes terminal color codes and GitHub runner timestamp/group prefixes cleanly.
3. **Zero-Leak Secret Scrubbing (`scrubSecrets`):** [`secret-scrubber.ts`](../../backend/src/lib/parser/secret-scrubber.ts) redacts fine-grained & classic GitHub tokens (`[REDACTED_GITHUB_TOKEN]`), Groq/NVIDIA/OpenAI/Anthropic/Google keys, AWS access keys (`AKIA`/`ASIA`), PEM private key blocks, database URIs (`postgres://...`), JWTs, and `Authorization` headers **before** anything touches PostgreSQL or an AI provider.
4. **300 KB Tail Window Slicing (`sliceFailedStepLog`):** Preserves `[L123]` line numbers so downstream AI claims can be line-grounded and never point to invented log lines.

### B. Deterministic SHA-256 Fingerprinting (`fingerprinter.ts`)
[`computeFailureSignature()`](../../backend/src/lib/parser/fingerprinter.ts) produces both a Tier-1 structural hash and a full normalized SHA-256 `signatureHash` by stripping volatile tokens:
- Line-number tags `[L123]`, UUIDs, memory addresses, runner temp workspace directories, timestamps, and durations.
- `extractNormalizedStackFrames()` parses JS/TS, Python, and Go/Rust/C++ stack frames (`file#function`, excluding `node_modules`).
- Identical bugs failing across two different PRs or runner directories therefore collapse into one `failure_signatures` row!

### C. Additive Heuristic Flakiness Scoring (`flakiness-engine.ts`)
[`assessFlakinessHeuristic()`](../../backend/src/lib/moat/flakiness-engine.ts) computes an honest, transparent `2–99` additive score (`modelType: 'heuristic'`), explicitly avoiding misleading Bayesian percentages when history is sparse:
- Transient infra signals (`exit code 137` OOM, `ECONNRESET`, `ETIMEDOUT`, `HTTP 5xx`, registry outages) classify immediately as `infra_transient` (`score: 2`).
- Signals such as `sameShaRetryPasses`, cross-PR spread (`uniquePrsAffected`), default-branch frequency (`mainBranchOccurrences`), code-change intersection, and `TRANSIENT_PATTERNS` build the score, while fewer than 3 fresh observations in the 30-day window keep `historyStatus: 'insufficient_history'`.
