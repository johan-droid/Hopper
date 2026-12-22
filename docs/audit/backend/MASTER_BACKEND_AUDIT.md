# Hopper Master Backend Audit

**Repository:** `https://github.com/johan-droid/Hopper.git`  
**Audit Branch:** `audit/backend-deep-inspection` (branched from `main` at `f4d3796`)  
**Date:** 2026-12-22  
**Architecture Preserved:** Express 4 + TypeScript, PostgreSQL 16 + `pgvector` durable outbox, Vercel deployment. No Redis, BullMQ, Cloudflare, or billing dependencies introduced.

---

## Executive Summary

A source-level, execution-path inspection of the Hopper backend uncovered **32 confirmed defects** (**1 Critical**, **8 High**, **15 Medium**, **1 Low/Medium**, **7 Low**) across Phases 01–03, 05 & 06 plus **19 deferred/informational items**. **31** confirmed defects are fully remediated and **1** (`BE-018`) is partially mitigated (system telemetry tables fixed; tenant-context RLS wiring tracked as architectural follow-up). All fixes are covered by regression tests (`backend/tests/backend-deep-audit.test.ts`, `backend/tests/rls-coverage.test.ts`, `backend/tests/migrations.test.ts` + full existing suite).

Historical migration files `0001`–`0032` were left untouched; Phase 05 added one forward-only, idempotent migration (`0033_tenant_rls_hardening.sql`) that strictly tightens RLS without weakening any policy. No new npm dependencies were added.

---

## Subsystem Verdicts

| Subsystem | Verdict | Key Findings |
|---|---|---|
| **Authentication & OAuth** (`middleware/auth.ts`, `routes/auth.ts`, `lib/github/user-auth.ts`) | **CONDITIONAL PASS** | Fixed **BE-002**, **BE-004**, **BE-005**. Deferred **BE-INFO-02** (`user_metadata.provider_id` Supabase config check) & **BE-INFO-10**. |
| **Platform & Tenant Authorization** (`role-guards.ts`, `tenant-access.ts`, `rbac.ts`, `workspaces.ts`, `organizations.ts`, `repositories.ts`, `0033`) | **CONDITIONAL PASS** | Fixed **BE-001**, **BE-003**, **BE-023** (`repositories` `NULL`-workspace RLS bypass & `user_profiles` privilege self-escalation trigger), **BE-024** (atomic advisory-locked member mutations), **BE-025** (CAS `repoRepo.linkWorkspace` + leaf propagation), **BE-026** (worker membership re-check), **BE-027** (`org_login` join scoping), and **BE-028** (`UUID_REGEX` in `rbac.ts`, null profile guards, `'member'` read role, repo-scoped signature lookup). Tenant `withTenantContext` wiring remains deferred under **BE-018**. |
| **Webhooks & Cron Ingress** (`routes/webhooks.ts`, `routes/cron.ts`, `queue/coordination.ts`) | **PASS** | HMAC-SHA256 verified over raw body; durable delivery state machine with lease fencing; `CRON_SECRET` via `timingSafeEqual`. Fixed **BE-031** (scrubbed cron/webhook error logs & JSON + eliminated duplicate prod org lookup). Noted **BE-INFO-07**, **BE-INFO-19**. |
| **Durable Queue & Workers** (`queue/job-store.ts`, `queue/consumer.ts`, `workers/processors/*`) | **PASS** | Fixed **BE-006** (atomic fenced `fail()` & fenced `retry()`). Noted **BE-INFO-08** (Slack processor flakiness overwrite). |
| **GitHub Integration & Log Pipeline** (`api-client.ts`, `log-fetcher.ts`, `pr-reporter.ts`, `sync-service.ts`, `secret-scrubber.ts`) | **PASS** | Fixed **BE-003**, **BE-007**, **BE-009**, **BE-010**. Noted **BE-INFO-04**, **BE-INFO-06**. |
| **SSRF & Crypto Controls** (`ssrf-guard.ts`, `credential-crypto.ts`, `session-revocation.ts`) | **CONDITIONAL PASS** | Fixed **BE-009** (IPv6 transition ranges, trailing dots, prod loopback). Deferred **BE-INFO-01** (DNS rebinding pinning via `undici`) & **BE-INFO-05**. |
| **Database Layer & Migrations** (`db/client.ts`, `db/migrator.ts`, repositories, `0001`–`0032`) | **CONDITIONAL PASS** | Fixed **BE-011**, **BE-017** (`PUBLIC:EXECUTE` revoked on all custom functions + default privileges locked), **BE-019** (fail-fast `HOPPER_APP_PASSWORD` check & fail-closed `PASSWORD NULL` on migration failure), **BE-020** (`FOR UPDATE` lock on attachment cap), **BE-021** (7 hot FK/lookup indexes added, 2 duplicate indexes dropped), and **BE-022** (non-finite embedding guard). Partially mitigated **BE-018** (`ai_gateway_requests`/`ai_circuit_breakers` runtime write policies added; tenant-table `withTenantContext` wiring deferred). Documented **BE-INFO-13**–**BE-INFO-18**. |
| **Feedback, Security Disclosures & Notifications** (`feedback.ts`, `admin-feedback.ts`, `security-reports.ts`, `admin-security-reports.ts`, `notifications.ts`, `attachment-validator.ts`) | **PASS** | Magic-byte binary validation, AES-256-GCM at rest with `503` fail-closed when unconfigured, strict role separation after **BE-001**. Noted **BE-INFO-09**. |
| **Observability, Telemetry & Core APIs** (`telemetry.ts`, `metrics.ts`, `diagnose.ts`, `failures.ts`, `signatures.ts`, `dashboard.ts`) | **PASS** | Fixed **BE-008**, **BE-011**, **BE-027** (`org_login` join scoping), **BE-029** (`logout` RL + JWT-shape guard), **BE-030** (safe `req.body ?? {}`), **BE-032** (query string narrowing). Noted **BE-INFO-19**. |

---

## Documents in This Audit Package

- [FINDINGS_REGISTER.md](./FINDINGS_REGISTER.md) — Exact file/line evidence, reproduction steps, root causes, and remediations.
- [REMEDIATION_TRACKER.md](./REMEDIATION_TRACKER.md) — Status table for every finding and deferred item.
- [ARCHITECTURE_MAP.md](./ARCHITECTURE_MAP.md) — Verified middleware pipeline, router auth matrix, and trust boundaries.
- [VERIFICATION_LEDGER.md](./VERIFICATION_LEDGER.md) — Exact test, typecheck, and build verification output.
