# Production Remediation & Billing Removal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (implementation stays single-agent per AGENTS.md; a read-only reviewer subagent is used only for the final independent review, as explicitly authorized).

**Goal:** Remove all payment infrastructure, implement the real production queue consumer, fix webhook retry loss, complete security hardening, make diagnoses evidence-honest, and verify the production lifecycle — then push once to `origin/main`.

**Architecture:** Billing code is deleted, not gated; quota/plan enforcement becomes unconditional free access. The Vercel Queue callback is registered against the installed SDK contract and reuses `handleQueueMessage`. Webhook delivery uses an atomic PostgreSQL state machine with leases. Security and diagnosis changes are applied at their existing shared primitives.

**Tech Stack:** Node/Express, TypeScript, PostgreSQL 16 + pgvector, `@vercel/queue@0.11.0`, Next.js 16, Vitest, Playwright.

**Spec:** `docs/architecture/PRODUCTION_REMEDIATION_2026-12-16.md`

## Global Constraints

- Product is free: no subscription, payment, checkout, trial or paid-tier gate.
- No production deploy, DB mutation, credential rotation or external account changes.
- No weakening/deleting tests; no broad skips; no suppressed warnings.
- Forward-only migrations only; never edit published migrations.
- Push only to `origin/main`; no force push.

## Review Focus

- Billing remnants in routes, nav, schema, env, tests, docs. → Task 1 search assertions.
- Queue duplicate/concurrent delivery, malformed payload, retries, dead-letter. → Task 2 contract tests.
- Webhook retry after rate limit/enqueue failure must not be swallowed as duplicate. → Task 3 state-machine tests.
- Secret leakage through logs/prompts and TLS downgrade. → Task 4 boundary tests + TLS test.
- Cross-tenant access with pooled connections and missing context. → Task 4 isolation tests.
- Unsupported diagnosis claims and fabricated confidence. → Task 5 benchmark.

---

### Task 1: Remove billing completely

- [ ] Step 1: failing test: no billing route registered, no `plan`/`subscription`/checkout strings in source; `checkQuota` no longer blocks.
- [ ] Step 2: run, confirm FAIL.
- [ ] Step 3: delete `lib/billing/*`, `routes/billing.ts`, Stripe webhook branch, `BillingPage.tsx`, billing route/schema/API client fields, env vars, CORS header, `hasStripe`, quota/plan enforcement; new migration for payment-only columns if safe; update tests/docs.
- [ ] Step 4: run tests, confirm PASS; grep billing terms, confirm only historical archive docs.
- [ ] Step 5: lint + commit.

### Task 2: Production queue consumer

- [x] Step 1: read installed `@vercel/queue` SDK docs/types; record callback contract.
- [x] Step 2: failing contract tests for success/duplicate/concurrent/malformed/DB failure/timeout/retry/dead-letter/restart/idempotent completion.
- [x] Step 3: implement registered consumer + real drain schedule in `vercel.json`; wire `handleQueueMessage`.
- [x] Step 4: run contract tests, confirm PASS; document live-delivery limitation.
- [x] Step 5: lint + commit.

### Task 3: Webhook delivery state machine

- [x] Step 1: failing tests for the replay-after-failure sequence and lease recovery.
- [x] Step 2: implement atomic delivery states/leases in PostgreSQL + coordination helpers; preserve HMAC.
- [x] Step 3: run tests, confirm PASS.
- [x] Step 4: lint + commit.

### Task 4: Security hardening

- [ ] Step 1: failing scrubber tests for all listed token families + false positives; TLS verification test; tenant isolation tests.
- [ ] Step 2: extend `SecretScrubber`; replace insecure TLS default with verified CA/hostname plus explicit local override; apply transaction-local tenant context across workspace-scoped paths.
- [ ] Step 3: run all tests, confirm PASS.
- [ ] Step 4: lint + commit.

### Task 5: Diagnosis trustworthiness

- [ ] Step 1: failing benchmark fixtures for the 13 labelled categories and unsupported-claim/abstention checks.
- [ ] Step 2: remove Redis/Mongo inference and fabricated confidence; separate evidence/hypothesis; rename flakiness scoring as heuristic with signals.
- [ ] Step 3: run benchmark, record metrics; confirm PASS.
- [ ] Step 4: lint + commit.

### Task 6: Lifecycle, verification, review, delivery

- [ ] Step 1: production-mode integration test with real test job, SIGINT/SIGTERM, pool close, zero orphans, cleanup-safe timers.
- [ ] Step 2: full verification ladder + dependency audit + gitleaks + Vercel config validation.
- [ ] Step 3: independent read-only reviewer pass; fix P0/P1 findings with tests.
- [ ] Step 4: reconcile docs, inspect diff, commit, push to `origin/main`, verify SHA and CI.
