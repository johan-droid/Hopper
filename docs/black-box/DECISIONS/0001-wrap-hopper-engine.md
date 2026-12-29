# ADR 0001 — Wrap `HopperEngine` Instead of Rewriting

- **Status:** Accepted (APPROVE)
- **Date:** 2026-12-29

## Context
Phase 0 inspection found that Hopper already has `HopperEngine` (`backend/src/engine/index.ts`) coordinating 8 specialized sub-engines, along with hardened `webhooks.ts`, `queue/`, `lib/ai/gateway/`, and `db/repositories/`.

## Problem
Despite `HopperEngine`, `POST /api/diagnose/adhoc` and the CLI call `lib/*` primitives directly, and `HopperEngine`'s result lacks explicit contract versioning, correlation ID echoing, stage traces, and uniform partial-completion semantics.

## Considered Alternatives
1. Rewrite the backend into a new multi-service or 10-service pipeline.
2. Leave all callers independent and only add documentation.
3. Introduce a thin, versioned internal orchestration facade (`backend/src/black-box/`) wrapping `HopperEngine` and existing `lib/*` modules.

## Selected Approach
Option 3: wrap `HopperEngine` and existing `lib/*` helpers behind `BlackBox.process(request)`.

## Rejected Alternatives and Reasons
- **Option 1 (Rewrite):** Rejected — violates Rules 1, 2, and 4; duplicates battle-tested persistence, queue, AI gateway, and security code with high regression risk.
- **Option 2 (Docs only):** Rejected — does not solve contract inconsistency or partial-completion ambiguity across callers.

## Compatibility Implications
Zero breaking changes to HTTP routes, DB schemas, queue messages, or `HopperEngine` direct callers.

## Rollback Strategy
Delete `backend/src/black-box/`, remove its re-export in `backend/src/index.ts`, and revert the two caller delegations (`diagnose.ts` and `workflow-job.processor.ts`).
