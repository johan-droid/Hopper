# Black Box 1.0 — Backend Orchestration Layer

Black Box 1.0 is Hopper's unified, versioned internal orchestration boundary over the existing backend capabilities (`HopperEngine`, sub-engines, log normalization pipeline, flakiness engine, AI diagnosis/gateway, and observability).

It does **not** replace Express, PostgreSQL, the durable outbox (`hopper_job_queue`), `HopperEngine`, the AI gateway, or any existing public HTTP API contract.

## Documentation Index

| Document | Purpose |
|---|---|
| [BASELINE.md](./BASELINE.md) | Phase 0 factual inventory of the existing backend before Black Box 1.0 changes, with verification status and baseline test/build results. |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Stage-by-stage mapping from logical orchestration model to existing Hopper modules, reuse decisions, and compatibility risks. |
| [CONTRACT.md](./CONTRACT.md) | Specification of the internal versioned `BlackBox` interface (`schemaVersion: '1.0'`), request/response/error/stage contracts, and compatibility guarantees. |
| [SECURITY.md](./SECURITY.md) | Preserved security boundaries, secret redaction, webhook/auth/tenant invariants, and known risks. |
| [FAILURE-MODES.md](./FAILURE-MODES.md) | Explicit failure classification, partial-completion semantics, retry safety, and dependency outage behavior. |
| [MIGRATION-PLAN.md](./MIGRATION-PLAN.md) | Incremental adoption order, caller migration status, deferred work, and rollback procedures. |
| [PERFORMANCE.md](./PERFORMANCE.md) | Measured baseline timings, identified redundant operations, overhead analysis, and measurement limitations. |
| [TEST-REPORT.md](./TEST-REPORT.md) | Actual baseline and post-change verification evidence (lint, unit/integration tests, build). |
| [DECISIONS/](./DECISIONS/) | Architecture Decision Records (ADRs) for Black Box 1.0. |
| [CHANGELOG.md](./CHANGELOG.md) | Concise record of Black Box 1.0 additions and integrations. |

## Core Principle

> Consolidate responsibilities without destroying their existing boundaries.

Code location: `backend/src/black-box/`
