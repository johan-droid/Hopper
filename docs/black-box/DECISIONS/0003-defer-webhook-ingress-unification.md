# ADR 0003 — Defer Webhook Ingress Unification

- **Status:** Deferred (DEFER)
- **Date:** 2026-12-29

## Context
Phase 0 discovered that `backend/src/server/routes/webhooks.ts` is the active, hardened GitHub ingress (HMAC over raw body before lease claim, `beginWebhookDelivery` state machine, active installation/repo checks, tenant rate limit, durable PostgreSQL outbox enqueue). Meanwhile `backend/src/engine/ingestion/ingestion.engine.ts` contains an older, divergent `ingestGitHubWebhook()` method only called by `tests/ingestion-engine.test.ts`.

## Problem
Unifying them now would either risk regressing the hardened HTTP ingress or break existing `ingestion-engine.test.ts` expectations.

## Considered Alternatives
1. Rewrite `webhooks.ts` to call `IngestionEngine.ingestGitHubWebhook()`.
2. Delete `IngestionEngine.ingestGitHubWebhook()` immediately.
3. Keep `webhooks.ts` authoritative and defer unification/deprecation of the legacy method to a dedicated post-1.0 task.

## Selected Approach
Option 3: defer webhook ingress unification and keep `webhooks.ts` as the single production ingress.

## Rejected Alternatives and Reasons
- **Option 1:** Rejected — `IngestionEngine` lacks lease-state dedup, `workflow_run`/`installation*` handling, and active-installation DB verification; adopting it would weaken production security.
- **Option 2:** Rejected — would break existing `tests/ingestion-engine.test.ts` contract tests without fixing an active production bug.

## Compatibility Implications
Production webhook handling and `ingestion-engine.test.ts` both remain unchanged and green.

## Rollback Strategy
N/A (no code changed).
