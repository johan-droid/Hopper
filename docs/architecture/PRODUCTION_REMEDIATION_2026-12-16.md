# Production Remediation & Billing Removal — Design (2026-12-16)

## Intent and why

Hopper is now **free for all users**. Payment infrastructure must be removed,
not hidden. The latest independent audit also identified a missing production
queue-consumer endpoint, a webhook replay/event-loss sequence, incomplete
runtime secret redaction, insecure PostgreSQL TLS defaults, uneven tenant
context coverage, and diagnosis fallbacks that manufacture certainty. This
document is the design authority for remediating all of those in one
coordinated change, with one final push to `origin/main`.

## Goals

- No Stripe/billing/checkout/subscription/paid-tier code, routes, UI, tests,
  env vars, docs or database objects remain (payment DB objects only via a new
  forward-only migration when safe).
- A real, supported production queue-consumer path with schema validation,
  idempotency, bounded retries, dead-letter visibility and duplicate
  suppression, registered in the correct Vercel service.
- Webhook delivery state machine that never permanently loses an event after a
  retryable failure; HMAC verification preserved.
- Runtime secret redaction covering the token families in the brief without
  destroying log evidence; proven at every boundary.
- PostgreSQL TLS with real certificate/hostname verification in production and
  an explicit local-development override.
- Transaction-local tenant context on every workspace-scoped path, fail-closed.
- Evidence-first diagnoses: no Redis/Mongo guesses from generic errors, no
  fabricated probabilities, explicit facts vs hypotheses, honest heuristic
  flakiness scoring, deterministic labelled benchmark.
- Repeatable production-mode lifecycle test with a real test job, SIGINT and
  SIGTERM, worker drain, pool close, zero orphans, cleanup-safe timers.
- Frontend visual identity/themes/accessibility preserved; all docs reconciled.

## Non-goals / anti-goals

- No deployment, production DB mutation, credential rotation, Stripe account
  changes, GitHub App permission changes or Vercel env changes.
- No artificial limits or replacement paid tiers.
- No weakening/deleting failing tests, no suppressed warnings, no broad skips.
- No rewrite of the theme/design system beyond billing removal.

## Constraints

- Repo `AGENTS.md`: single primary implementer, canonical docs, forward-only
  idempotent migrations with explicit RLS, `origin/main` delivery, no force push.
- Latest explicit instruction authorizes a **read-only reviewer subagent** for
  independent review despite the no-subagent governance rule; implementation
  stays single-agent.
- Live Vercel Queue delivery, managed-Postgres CA validation and live GitHub
  App callbacks cannot be exercised without production credentials. Use
  provider-supported local/test contracts and local TLS servers, and report
  those as **explicitly unverified**.
- Do not modify published migrations; any schema change is a new numbered
  migration.

## Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| phased delivery, multiple pushes | Smaller reviews but leaves the product half-removed between phases | Rejected |
| **one coordinated remediation, one final push** | Large diff, but coherent product state and one verification gate | **Selected** |
| minimal patch of audit findings | Leaves dormant billing and missing consumer | Rejected |

## The decided how (workstream order)

1. **Billing removal.** Delete `lib/billing/*`, `routes/billing.ts`, the Stripe
   branch of `routes/webhooks.ts`, `BillingPage.tsx`, billing route entries,
   schema fields, env vars, CORS `stripe-signature`, `hasStripe` config,
   quota/plan enforcement (replaced by unconditional free access), billing
   tests and docs. Add a new forward-only migration only for payment-only
   columns/tables confirmed safe to drop; otherwise document retained inert
   columns. Verify no route or import requires payment.
2. **Production queue consumer.** Read the installed `@vercel/queue` SDK
   contract from `node_modules` (and Context7 if reachable) before writing any
   handler. Register the consumer with the real supported callback contract in
   the backend service; add a real `schedules` entry for the durable DB drain
   only if the contract and auth are verified. Reuse `handleQueueMessage`
   (already validates payloads and claims idempotency). Add contract tests for
   success, duplicate, concurrent delivery, malformed payload, DB failure,
   timeout, retry, dead-letter, restart and idempotent completion.
3. **Webhook state machine.** Replace the claim-before-work sequence with an
   atomic delivery row state machine (`received` → `processing` →
   `completed` / `retryable_failed` / `dead_lettered`) and processing leases.
   Transient failures remain retryable; rate limits and enqueue failures do
   not consume the event; completed replays are rejected. Preserve HMAC.
4. **Security.** Extend `SecretScrubber` with the required token families and
   boundary tests; replace `rejectUnauthorized: false` with verified CA and
   hostname validation plus explicit local override; apply transaction-local
   tenant context through all workspace-scoped repositories, including
   workers, fail-closed when absent.
5. **Diagnosis trust.** Remove Redis/Mongo inference and confident fallback
   probabilities; classify evidence specifically; separate facts/hypotheses/
   disproof; rename flakiness scoring as heuristic with signal exposure;
   build a deterministic labelled benchmark and report its measured metrics.
6. **Lifecycle, verification, delivery.** Production-mode integration test
   with a real test job, SIGINT/SIGTERM and orphan checks; full `AGENTS.md`
   §5.2 ladder plus dependency audit, gitleaks, Vercel config validation;
   independent read-only review; canonical docs reconciliation; commit and
   push to `origin/main`; verify exact SHA and CI.

## Left to the builder

Exact symbols, columns, migrations and SDK callback signatures are to be
confirmed by reading the code before each edit. Behavior changes follow TDD.
