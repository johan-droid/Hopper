# Hopper Backend Architecture Map & Trust Boundaries

**Branch:** `audit/backend-deep-inspection`  
**Base Commit:** `f4d3796`  
**Date:** 2026-12-22

---

## 1. Runtime Entrypoints & Topology

- **Express App Factory:** `backend/src/server/app.ts` (`createApp()`, `validateRuntimeConfig()`) — pure factory shared by local server (`backend/src/server/index.ts`), Vercel container routing (`vercel.json`), and integration tests.
- **Database & Durable Outbox:** PostgreSQL 16 + `pgvector` (`backend/src/db/client.ts`, `backend/src/db/migrator.ts`, 31 forward-only SQL migrations `0001`–`0031`).
- **Queue & Coordination:** PostgreSQL durable outbox (`backend/src/queue/job-store.ts`, `backend/src/queue/consumer.ts`, `backend/src/queue/coordination.ts`). No Redis, BullMQ, or Cloudflare bindings.
- **Background Worker & Scheduled Drain:**
  - `POST/ALL /api/cron/queue-drain` (`backend/src/server/routes/cron.ts`, scheduled every 15m in `vercel.json`).
  - Local polling worker (`backend/src/workers/index.ts`, `backend/src/workers/worker-entry.ts`).
  - Job processors: `workflow-job.processor.ts`, `github-sync.processor.ts`, `slack-alert.processor.ts`.

---

## 2. Express Middleware Pipeline (Execution Order)

1. Serverless `/api/index` path normalization (`app.ts:205-213`).
2. `securityHeadersMiddleware` (`middleware/security.ts`) — `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `HSTS` (prod), `Permissions-Policy`, strict API `CSP`.
3. Request ID sanitization + strict CORS allowlist + `Vary: Origin` (`app.ts:218-268`).
4. Structured access logging (path-only) + bounded HTTP metrics (`app.ts:272-300`).
5. Body parsing (`express.json` with `rawBody` buffer capture, `3mb` route-local override for attachment uploads, `urlencoded` `256kb`).
6. `sanitizePrototypeMiddleware` — recursive stripping of `__proto__`, `constructor`, `prototype` (`middleware/request-hardening.ts`).
7. `csrfOriginProtectionMiddleware` — origin/referer enforcement for `hopper_session` cookie mutations (exempts HMAC webhooks, `CRON_SECRET` cron, explicit `Bearer` tokens).
8. Shared mutation rate limiter (`api-mutation:<ip>`, 180 req/min via PostgreSQL `hopper_consume_rate_limit`).

---

## 3. Mounted Routers & Authentication Model

| Mount Path | Router File | Auth Boundary | Tenant / Role Boundary |
|---|---|---|---|
| `/api/health` | `app.ts:366` | Public | Returns dependency health (no raw error details) |
| `/api/auth` | `routes/auth.ts` | Mixed (OAuth, cookie/Bearer, `optionalAuth` on `/session`) | HMAC signed OAuth state + cookie bind + single-use replay claim; `dev-login` blocked in prod/preview |
| `/api/webhooks` | `routes/webhooks.ts` | GitHub HMAC-SHA256 over `rawBody` | Delivery state machine (`hopper_webhook_deliveries`), active installation/repo check (prod), per-org rate limit |
| `/api/cron` | `routes/cron.ts` | `Bearer CRON_SECRET` (`timingSafeEqual`) | Fails closed `503` when unset |
| `/api/metrics` | `routes/metrics.ts` | `Bearer METRICS_TOKEN \|\| CRON_SECRET` | Fails closed `503` when unset |
| `/api/diagnose` | `routes/diagnose.ts` | `requireAuth` | Per-user rate limit on `/adhoc`; workspace check on `/history` |
| `/api/dashboard` | `routes/dashboard.ts` | `requireAuth` | `canAccessOrganization` |
| `/api/signatures` | `routes/signatures.ts` | `requireAuth` | `canAccessRepository` / `findAccessibleByHash` |
| `/api/failures` | `routes/failures.ts` | `requireAuth` | `canAccessRepository` |
| `/api/repositories` | `routes/repositories.ts` | `requireAuth` | Workspace/org access; transfer requires `owner`/`admin` on both source & target |
| `/api/organizations` | `routes/organizations.ts` | `requireAuth` | `canAccessWorkspace` / `listByUserWorkspaces` |
| `/api/workspaces` | `routes/workspaces.ts` | `requireAuth` | `requireWorkspaceRole`, advisory-locked last-owner invariant |
| `/api/user` | `routes/users.ts` | `requireAuth` | Self-profile only; workspace switch requires membership |
| `/api/onboarding` | `routes/onboarding.ts` | `requireAuth` | Self + verified workspace membership |
| `/api/telemetry` | `routes/telemetry.ts` | `requireAuth` | Workspace-scoped metrics (`overview`), `owner`/`admin` (`audit-logs`) |
| `/api/feedback` | `routes/feedback.ts` | `requireAuth` | Own submissions + magic-byte validated attachments |
| `/api/admin/feedback` | `routes/admin-feedback.ts` | `requireAuth` + `requireFeedbackAdmin` | Platform Feedback Admin (immutable UUID env allowlist or DB flag) |
| `/api/security-reports` | `routes/security-reports.ts` | `requireAuth` | Reporter-only + AES-256-GCM at rest (`HOPPER_ENCRYPTION_KEY`) |
| `/api/admin/security-reports` | `routes/admin-security-reports.ts` | `requireAuth` + `requireSecurityReviewer` | Platform Security Reviewer (isolated from Feedback Admins) |
| `/api/notifications` | `routes/notifications.ts` | `requireAuth` | Strictly `req.userProfileId`-scoped |

---

## 4. External Egress & Trust Boundaries

- **GitHub REST API:** Centralized in `lib/github/api-client.ts` (strict host allowlist, `https:` required in production, manual redirect handling with `assertSafeOutboundUrl` per hop and cross-origin credential stripping).
- **Slack / Discord / Alert Webhooks:** Validated with `assertSafeOutboundUrl` (`redirect: 'error'`, HTTPS-only, IPv4/IPv6 private/reserved/transition range blocking, DNS lookup in non-test).
- **AI Gateway & Diagnosis:** `lib/ai/diagnose.ts` + `lib/ai/gateway/*` — logs pass through `normalizeFailureLog` (`ansi-stripper` → `secret-scrubber` → `log-slicer` → `fingerprinter`) and are bounded and grounded before returning.
- **Database Credentials:** `DATABASE_URL` (pooled least-privilege runtime role) vs `DIRECT_URL` (migrations only); verified TLS mandatory for non-loopback hosts in production with Supabase Root 2021 CA support.
