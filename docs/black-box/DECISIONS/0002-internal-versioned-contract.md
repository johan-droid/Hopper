# ADR 0002 — Keep Black Box 1.0 Internal & Versioned

- **Status:** Accepted (APPROVE)
- **Date:** 2026-12-29

## Context
Black Box 1.0 needs a stable interface with explicit versioning, Zod input validation, correlation IDs, evidence references, and clear distinction between complete, partial, skipped, deferred, duplicate, and failed outcomes.

## Problem
Exposing a new public HTTP endpoint in 1.0 would expand the attack surface, create duplicate API contracts alongside `/api/diagnose/adhoc` and `/api/webhooks/github`, and force frontend or external coordination without product demand.

## Considered Alternatives
1. Expose a new public `/api/black-box/process` endpoint.
2. Expose a TypeScript-only internal `BlackBox` interface (`schemaVersion: '1.0'`) inside the backend workspace.

## Selected Approach
Option 2: internal versioned `BlackBox` interface with Zod validation at the orchestration boundary.

## Rejected Alternatives and Reasons
- **Option 1 (Public endpoint):** Rejected — unnecessary surface area; no existing consumer requires a new public route in 1.0.

## Compatibility Implications
Frontend contracts and existing public API routes remain completely unchanged.

## Rollback Strategy
Revert the `backend/src/black-box/` module and caller wiring; no external clients depend on it.
