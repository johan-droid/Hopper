# 15 — Glossary

Plain-English definitions of terms used throughout Hopper's code, database, and UI.

---

- **Ad-hoc Diagnosis (`POST /api/diagnose/adhoc`):** On-demand analysis triggered when a user pastes raw CI logs directly into Investigations instead of waiting for a GitHub Actions webhook.
- **`AiGateway` (`backend/src/lib/ai/gateway/`):** Centralized LLM router handling secret scrubbing, model selection (`task-registry.ts`, `model-registry.ts`), per-provider circuit breakers, bulkheads, exponential backoff retries, budget checks, and failover.
- **`AgentOrchestrator`:** Bounded 6-stage AI workflow runner (`agent-orchestrator.ts`) enforcing hard caps on steps, tool calls, tokens, and wall-clock deadline (`AbortController`), with line-number grounding verification.
- **Canonical CI Event (`CanonicalCIEvent`):** Normalized internal TypeScript structure created from raw GitHub webhook payloads inside `IngestionEngine` / `webhooks.ts`.
- **Cloud Moat (`failure_signatures`):** Repository-scoped table storing SHA-256 fingerprints, normalized error templates, cross-run failure counters, `pgvector` embeddings, heuristic flakiness scores, and 6-hour cached diagnoses.
- **Deterministic Fallback (`synthesizeDeterministicDiagnosis`):** Rule-based offline diagnostic generator used when `AI_PROVIDER=mock`, credentials are missing, or every configured LLM provider fails/times out (`isFallback: true`).
- **Diagnosis Lock (`hopper_diagnosis_locks`):** PostgreSQL lease keyed by `(repo_id, commitSha:signatureHash)` preventing a parallel CI matrix burst from triggering redundant concurrent LLM diagnoses on the exact same commit error.
- **Durable Outbox (`hopper_job_queue`):** PostgreSQL table storing asynchronous background jobs (`process-workflow-job`, `process-github-sync`, `process-slack-alert`), claimed safely by multiple workers via `SELECT ... FOR UPDATE SKIP LOCKED`. Dead-lettered jobs move to `hopper_job_dead_letters`.
- **Flakiness Heuristic Score (`2–99`):** Transparent additive score (`modelType: 'heuristic'`) computed in `flakiness-engine.ts` from same-SHA retry passes, multi-PR spread, default-branch failures, and transient pattern regexes—explicitly **not** a calibrated statistical probability.
- **`hopper_app`:** Least-privilege PostgreSQL runtime database role used by `DATABASE_URL` in production, distinct from the admin `DIRECT_URL` role used only for migrations.
- **Installation Token:** Short-lived GitHub REST API token minted by exchanging an RS256 App JWT (`generateAppJwt`) for a specific `github_installation_id`.
- **`NormalizationEngine` / `ci-log-pipeline.ts`:** Sequential log pipeline that caps raw logs (600 KB), strips ANSI color codes, redacts secrets (`SecretScrubber`), and slices the 300 KB failure window with `[Lxx]` line numbers.
- **Sticky PR Comment:** Single Hopper diagnostic comment updated in place on a GitHub Pull Request (`<!-- ci-failure-diagnosis-sticky-marker -->`) so repeated pushes never spam PR threads.
- **Tenant / Workspace / Organization:** In Hopper, an **Organization** represents a GitHub App installation (`organizations`), while a **Workspace** (`workspaces`) owns RBAC membership (`owner`, `admin`, `developer`, `viewer`) and links to organizations (`0007_link_workspace_organizations.sql`).
- **`workspace_sync_states`:** PostgreSQL table tracking asynchronous GitHub repo import state (`idle`, `queued`, `syncing`, `completed`, `failed`, `reauth_required`) and encrypted short-lived server-side token handoff.
