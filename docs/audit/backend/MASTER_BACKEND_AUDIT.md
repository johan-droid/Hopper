# Hopper Master Backend Audit

**Repository:** `https://github.com/johan-droid/Hopper.git`  
**Audit Branch:** `audit/backend-deep-inspection` (branched from `main` at `f4d3796`)  
**Date:** 2026-12-22  
**Architecture Preserved:** Express 4 + TypeScript, PostgreSQL 16 + `pgvector` durable outbox, Vercel deployment. No Redis, BullMQ, Cloudflare, or billing dependencies introduced.

---

## Executive Summary

A source-level, execution-path inspection of the Hopper backend uncovered **59 confirmed defects** (**1 Critical**, **13 High**, **28 Medium**, **1 Low/Medium**, **16 Low**) across Phases 01–03, 05–12 plus **21 open deferred/informational items** (`BE-INFO-04` closed by `BE-047`, `BE-INFO-06` closed by `BE-034`; `BE-INFO-20`–`BE-INFO-23` added). **58** confirmed defects are fully remediated and **1** (`BE-018`) is partially mitigated (system telemetry tables fixed; tenant-context RLS wiring tracked as architectural follow-up). All fixes are covered by regression tests (`backend/tests/backend-deep-audit.test.ts`, `backend/tests/rls-coverage.test.ts`, `backend/tests/migrations.test.ts`, `backend/tests/ai-gateway-hardening.test.ts`, `backend/tests/ai-provider-reliability.test.ts`, `backend/tests/alert-dispatch.test.ts` + full existing suite).

Historical migration files `0001`–`0033` were left untouched; Phase 05 added `0033_tenant_rls_hardening.sql` and Phase 08 added `0034_queue_processed_events_lease_and_recovery.sql` (forward-only, idempotent). No new npm dependencies were added.

---

## Subsystem Verdicts

| Subsystem | Verdict | Key Findings |
|---|---|---|
| **Authentication & OAuth** (`middleware/auth.ts`, `routes/auth.ts`, `lib/github/user-auth.ts`) | **CONDITIONAL PASS** | Fixed **BE-002**, **BE-004**, **BE-005**. Deferred **BE-INFO-02** (`user_metadata.provider_id` Supabase config check) & **BE-INFO-10**. |
| **Platform & Tenant Authorization** (`role-guards.ts`, `tenant-access.ts`, `rbac.ts`, `workspaces.ts`, `organizations.ts`, `repositories.ts`, `0033`) | **CONDITIONAL PASS** | Fixed **BE-001**, **BE-003**, **BE-023** (`repositories` `NULL`-workspace RLS bypass & `user_profiles` privilege self-escalation trigger), **BE-024** (atomic advisory-locked member mutations), **BE-025** (CAS `repoRepo.linkWorkspace` + leaf propagation), **BE-026** (worker membership re-check), **BE-027** (`org_login` join scoping), and **BE-028** (`UUID_REGEX` in `rbac.ts`, null profile guards, `'member'` read role, repo-scoped signature lookup). Tenant `withTenantContext` wiring remains deferred under **BE-018**. |
| **Webhooks & Cron Ingress** (`routes/webhooks.ts`, `routes/cron.ts`, `queue/coordination.ts`) | **PASS** | HMAC-SHA256 verified over raw body; durable delivery state machine with lease fencing; `CRON_SECRET` via `timingSafeEqual`. Fixed **BE-031** (scrubbed cron/webhook error logs & JSON + eliminated duplicate prod org lookup) and **BE-036** (strict positive-int IDs & required `workflow_job.id` in prod `422` guard). Noted **BE-INFO-07**, **BE-INFO-19**, **BE-INFO-20**. |
| **Durable Queue & Workers** (`queue/*`, `workers/*`, `routes/cron.ts`, `0010`, `0029`, `0034`) | **PASS** | At-least-once PostgreSQL outbox (`FOR UPDATE SKIP LOCKED`) with idempotent side effects. Fixed **BE-006**, **BE-033**, **BE-038**, **BE-039** (`in_flight` vs. `completed` `hopper_processed_events` lease & reap recovery in `0034`), **BE-040** (single-statement atomic CTE `fail()` + DLQ insert + `scrubSecrets()`), **BE-041** (lease-loss log, fenced `processQueuedJob`, UUID cron `workerId`, clamped `QUEUE_DRAIN_BATCH`/`maxAttempts`), **BE-042** (atomic `requeueDeadLetter()`, clamped `WORKER_CONCURRENCY`, scrubbed worker errors), **BE-043** (expired `renewLease()` block), and **BE-044** (scrubbed coordination logs, `InMemoryJobStore` per-queue idempotency & reaped `lastError`). Noted **BE-INFO-08**, **BE-INFO-21**. |
| **GitHub Integration & Log Pipeline** (`app-auth.ts`, `api-client.ts`, `rate-limiter.ts`, `log-fetcher.ts`, `pr-reporter.ts`, `sync-service.ts`, `lib/parser/*`, `engine/normalization/*`) | **PASS** | Fixed **BE-003**, **BE-007**, **BE-009**, **BE-010**, **BE-033**–**BE-038**, **BE-045** (truncated PEM + Groq/NVIDIA/npm/Cookie redaction), **BE-046** (OSC/NUL/bidi/CR strip, tail-reserved exit summary, Cargo/Playwright detection), **BE-047** (chunked `Uint8Array.set()` ring buffer: **10 MB in 3.06 ms, 0.57 MB heap delta**, closing **BE-INFO-04**), **BE-048** (accurate `scrubbedSecretCount`), and **BE-049** (`tool-registry.ts` `</untrusted_ci_log>` tag strip + `scrubSecrets()`). Noted **BE-INFO-20**, **BE-INFO-22**. |
| **SSRF & Crypto Controls** (`ssrf-guard.ts`, `credential-crypto.ts`, `session-revocation.ts`) | **CONDITIONAL PASS** | Fixed **BE-009** (IPv6 transition ranges, trailing dots, prod loopback). Deferred **BE-INFO-01** (DNS rebinding pinning via `undici`) & **BE-INFO-05**. |
| **Database Layer & Migrations** (`db/client.ts`, `db/migrator.ts`, repositories, `0001`–`0032`) | **CONDITIONAL PASS** | Fixed **BE-011**, **BE-017** (`PUBLIC:EXECUTE` revoked on all custom functions + default privileges locked), **BE-019** (fail-fast `HOPPER_APP_PASSWORD` check & fail-closed `PASSWORD NULL` on migration failure), **BE-020** (`FOR UPDATE` lock on attachment cap), **BE-021** (7 hot FK/lookup indexes added, 2 duplicate indexes dropped), and **BE-022** (non-finite embedding guard). Partially mitigated **BE-018** (`ai_gateway_requests`/`ai_circuit_breakers` runtime write policies added; tenant-table `withTenantContext` wiring deferred). Documented **BE-INFO-13**–**BE-INFO-18**. |
| **Feedback, Security Disclosures & Notifications** (`feedback.ts`, `admin-feedback.ts`, `security-reports.ts`, `admin-security-reports.ts`, `notifications.ts`, `attachment-validator.ts`) | **PASS** | Magic-byte binary validation, AES-256-GCM at rest with `503` fail-closed when unconfigured, strict role separation after **BE-001**. Noted **BE-INFO-09**. |
| **AI Gateway & Agent Orchestration** (`lib/ai/gateway/*`, `lib/ai/diagnosis/*`, `engine/diagnosis/*`, `lib/ai/budget-controller.ts`) | **PASS** | Fixed **BE-049** (`tool-registry.ts` tag strip + scrub), **BE-055** (hard upper caps on `AI_MAX_RETRIES` `0..5`, concurrency `1..100`, timeouts `120s`/`300s`), **BE-056** (whitespace & <6-char punctuation grounding false positives), **BE-057** (`provider-runner.ts` transient retry body cancel + accurate heuristic tool description), and **BE-060** (non-negative token clamping in `settleReservation()` + cron wiring for `reconcileExpiredReservations()`). 6-way concurrent budget race test passed cleanly (`2` allowed / `4` rejected). |
| **Observability, Telemetry & Core APIs** (`telemetry.ts`, `metrics.ts`, `metrics-snapshot.ts`, `alert-dispatch.ts`, `diagnose.ts`, `failures.ts`, `signatures.ts`, `dashboard.ts`, `fingerprinter.ts`, `flakiness-engine.ts`, `embeddings.ts`, `intelligence.engine.ts`) | **PASS** | Fixed **BE-008**, **BE-011**, **BE-027**, **BE-029**, **BE-030**, **BE-032**, **BE-050**, **BE-051**, **BE-053**, **BE-054**, **BE-058** (`scrubSecrets()` on `metrics-snapshot.ts` error paths), and **BE-059** (`parseCooldownMs()` + `!res.ok` response body cancellation in `alert-dispatch.ts`). Noted **BE-INFO-19**, **BE-INFO-23** (`modelType: 'heuristic'`, not calibrated Bayesian posterior). |

---

## Documents in This Audit Package

- [FINDINGS_REGISTER.md](./FINDINGS_REGISTER.md) — Exact file/line evidence, reproduction steps, root causes, and remediations.
- [REMEDIATION_TRACKER.md](./REMEDIATION_TRACKER.md) — Status table for every finding and deferred item.
- [ARCHITECTURE_MAP.md](./ARCHITECTURE_MAP.md) — Verified middleware pipeline, router auth matrix, and trust boundaries.
- [VERIFICATION_LEDGER.md](./VERIFICATION_LEDGER.md) — Exact test, typecheck, and build verification output.
