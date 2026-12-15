# Hopper — Full-Stack Engineering Audit, Backend Integration & Production Readiness Report

> **Repository:** `johan-droid/Hopper` (`main`)
> **Audit & Implementation Date:** December 15, 2026
> **Architecture Stack:** Next.js 16.5.0 (React 19, TanStack Query v5, Zustand) + Express 4 (TypeScript, Zod) + PostgreSQL 16 (`pgvector`, RLS) + Vercel Multi-Service (`vercel.json`)
> **Retired Architecture Confirmed Absent:** Redis, BullMQ, Cloudflare Workers/Pages, Wrangler

---

## A. Architecture & Integration Overview

```text
Browser (Next.js 16 App Router: /app/*, /login, /signup)
  │  Bearer JWT / HttpOnly hopper_session cookie + Zod runtime contracts
  ▼
Express 4 API Gateway (backend/src/server/app.ts)
  ├── /api/health            -> DB ping + coordination health + durable queue metrics
  ├── /api/auth/*            -> GitHub OAuth / token sign-in + org/repo sync
  ├── /api/workspaces/*      -> Workspace CRUD, members/roles RBAC, org linking + audit log
  ├── /api/user/*            -> Profile read/update + persistent active workspace switch
  ├── /api/repositories/*    -> Tenant-verified repo list, failure feed, workspace linking
  ├── /api/failures/:id      -> Tenant-verified single workflow failure + report (NEW)
  ├── /api/signatures/:id    -> UUID OR SHA-256 hash lookup + cross-run timeline
  ├── /api/dashboard/:slug   -> Batched flaky leaderboard & quota summary (N+1 eliminated)
  ├── /api/organizations       -> Sanitized org quota & installation status (NEW)
  ├── /api/billing/checkout  -> Owner/admin Stripe checkout session + redirect allowlist
  ├── /api/diagnose/*        -> Stored workspace diagnosis history + rate-limited adhoc
  ├── /api/telemetry/*       -> Scoped AI/queue/pipeline telemetry + admin audit logs (NEW)
  ├── /api/onboarding/*      -> Per-user/workspace versioned tour & note persistence
  ├── /api/webhooks/*        -> HMAC-verified GitHub Actions & Stripe webhook ingestion
  └── /api/cron/queue-drain  -> Timing-safe CRON_SECRET backstop drain + 90d pruning
  ▼
PostgreSQL 16 + pgvector (Migrations 0001–0017, FORCE RLS, hopper_app runtime role)
```

---

## B. Database Architecture & Schema Additions

### 1. Migration `0017_audit_logs_and_telemetry.sql` (Applied & Verified)
- **`workspace_audit_logs`**: Stores security-sensitive mutations (`workspace.*`, `user.profile_updated`, `repository.linked_workspace`, `organization.linked_workspace`, `billing.checkout_initiated`) with `workspace_id`, `actor_profile_id`, `action`, `resource_type`, `resource_id`, scrubbed JSONB `metadata`, `ip_address`, `request_id`, and `created_at`.
  - Composite indexes: `idx_workspace_audit_ws_created`, `idx_workspace_audit_action_created`.
- **`system_telemetry_events`**: Stores scrubbed product, integration, and AI operational events with `category` CHECK constraint (`'api' | 'product' | 'integration' | 'ai' | 'job' | 'security'`).
  - Composite indexes: `idx_sys_telemetry_ws_created`, `idx_sys_telemetry_category_created`, `idx_sys_telemetry_created`.
- **Bounded Retention Policy**: `public.hopper_prune_operational_records(retention_days INT DEFAULT 90)` deletes rows older than 90 days in bounded 2,000-row batches across `system_telemetry_events`, `workspace_audit_logs`, and `ai_gateway_requests` during `/api/cron/queue-drain`.
- **RLS & Role Isolation**: Both tables enable `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`, workspace-scoped `SELECT` policies (`get_user_workspace_ids`), `REVOKE ALL ... FROM anon, authenticated`, and `hopper_app` runtime policies matching migration `0016`.

### 2. Core Entity-Relationship Diagram (Mermaid)

```mermaid
erDiagram
    user_profiles ||--o{ workspaces : "owns"
    workspaces ||--o{ workspace_members : "has"
    user_profiles ||--o{ workspace_members : "joins"
    workspaces ||--o{ organizations : "scopes"
    workspaces ||--o{ repositories : "scopes"
    workspaces ||--o{ workspace_audit_logs : "records"
    workspaces ||--o{ system_telemetry_events : "emits"
    workspaces ||--o{ user_onboarding_states : "tracks"
    organizations ||--o{ repositories : "owns"
    organizations ||--o{ ai_gateway_requests : "meters"
    repositories ||--o{ failure_signatures : "groups"
    repositories ||--o{ workflow_failures : "logs"
    failure_signatures ||--o{ workflow_failures : "fingerprints"
    workflow_failures ||--o| diagnostic_reports : "explains"
```

### 3. Credential Protection Architecture (`backend/src/lib/security/credential-crypto.ts`)
- Implemented AES-256-GCM authenticated envelope encryption (`v1:<keyId>:<iv>:<authTag>:<ciphertext>`) bound to `HOPPER_ENCRYPTION_KEY` with key-rotation support (`HOPPER_ENCRYPTION_KEY_ID` + `HOPPER_ENCRYPTION_PREVIOUS_KEYS`), explicit tamper rejection, safe value masking (`maskSecretValue`), and fail-closed refusal when no key is configured.
- Telemetry and audit writers (`backend/src/lib/telemetry/event-recorder.ts`) run `sanitizeTelemetryPayload()` across every attribute/metadata tree before PostgreSQL persistence, redacting sensitive keys (`token`, `secret`, `authorization`, `password`, `webhook_url`, etc.) and scrubbing credential patterns (`scrubSecrets`).

---

## C. Security Vulnerabilities Identified & Fixed

| ID | Severity | Location | Finding | Resolution & Verification |
|---|---|---|---|---|
| **SEC-NEW-01** | **CRITICAL (P0)** | `dashboard.ts`, `repositories.ts`, `signatures.ts` | Fail-open `else { hasAccess = true; }` branches permitted any authenticated user to read organizations, repositories, or failure signatures whose `workspace_id` was `NULL` (pre-link webhook state). | Replaced with centralized fail-closed helpers in `backend/src/server/middleware/tenant-access.ts`; verified by `security-tenant-isolation.test.ts` + `full-stack-integration.test.ts`. |
| **SEC-NEW-02** | **HIGH (P0)** | `billing.ts` | `POST /api/billing/checkout` fell open when `org.workspace_id` or `req.userProfileId` was missing and allowed any workspace member to trigger checkout. | Enforced `canAccessOrganization(..., { allowedRoles: ['owner', 'admin'] })` + audit logging; verified by `billing-security.test.ts`. |
| **SEC-NEW-03** | **MEDIUM (P1)** | `signatures.ts` | Passing a SHA-256 `signatureHash` from `OverviewPage` into `GET /api/signatures/:id` caused an unhandled Postgres `22P02` invalid UUID cast error. | Added UUID detection + tenant-scoped `findAccessibleByHash` / `existsByHash` lookup (`200`/`403`/`404` cleanly); verified in `full-stack-integration.test.ts`. |
| **SEC-NEW-04** | **MEDIUM (P1)** | `failures.ts` | Non-UUID `:failureId` crashed Postgres UUID parsing; single failure route missing entirely. | Added `UUID_REGEX` guard returning clean `404`, fail-closed tenant verification, and `scrubSecrets` redaction on output. |
| **SEC-NEW-05** | **LOW (P2)** | `cron.ts` | `CRON_SECRET` Bearer comparison used direct `!==` string equality. | Replaced with constant-length `crypto.timingSafeEqual`. |

---

## D. Automated Verification Results (Observed After Final Code Edits)

| Gate | Command | Result | Scope Notes |
|---|---|---|---|
| **Typecheck (`tsc`)** | `npm run lint` | **PASS** (0 errors) | Covers full `backend` and `frontend` TypeScript projects |
| **Backend Tests** | `npm test` | **PASS** — **49 / 49** files (**360 / 360** tests) | Includes live PostgreSQL 16 container RLS & migration `0017` tests (`rls-coverage`, `security-tenant-isolation`, `full-stack-integration`) |
| **Frontend Tests** | `npm run test:frontend` | **PASS** — **6 / 6** files (**55 / 55** tests) | Vitest unit & Zod boundary contract suite |
| **Production Build** | `npm run build` | **PASS** | `tsup` backend ESM+DTS + Next.js 16.5.0 Turbopack (`20/20` static & dynamic routes) |
| **Playwright E2E** | `npm --prefix frontend run test:e2e` | **PASS** — **73 passed**, 1 skipped | Desktop (`1440x900`) & mobile (`390x844`); 1 pre-existing mobile-nav skip on desktop viewport; `/api/**` intercepted cleanly per suite contract |
| **SDLC Lifecycle** | `npm --prefix backend run lifecycle` | **PASS** — **8 / 8** stages | Full static, test, bundle, synthetic log simulation, and Docker check |

---

## E. Feature Integration Matrix

| Feature | Classification | Evidence & Notes |
|---|---|---|
| **Authentication (`/login`, `/signup`, `/api/auth/*`)** | **PARTIALLY FUNCTIONAL (Gated in Prod)** | Full OAuth + cookie JWT + `/api/auth/me` works locally and in tests; production live GitHub login requires `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` env vars. |
| **Dashboard (`/app/overview`, `/api/dashboard/:orgSlug`)** | **FULLY FUNCTIONAL** | Real persisted leaderboard (batched non-N+1 queries), failure trends, and working signature hash links. |
| **Workspaces & Switching (`Sidebar`, `WorkspaceProvider`, `/api/workspaces/*`, `PATCH /api/user/profile/workspace`)** | **FULLY FUNCTIONAL** | Native `<dialog>` creation modal, server-persisted active workspace switch, owner/admin metadata updates. |
| **Repositories & Activity (`/app/repositories`, `/app/activity`, `/api/repositories/*`)** | **FULLY FUNCTIONAL** | Fail-closed workspace scoping, failure history feeds, links to single failure detail. |
| **Single Failure Detail (`/app/failures/:failureId`, `GET /api/failures/:failureId`)** | **FULLY FUNCTIONAL** | Verified log snippet, highlighted report lines, signature deep link, 401/403/404 handling. |
| **Signature Investigation & Ad-hoc Sandbox (`/app/investigations`, `/api/signatures/:id`, `/api/diagnose/adhoc`)** | **FULLY FUNCTIONAL** | Resolves both UUID and SHA-256 `signatureHash`, rate-limited ad-hoc diagnosis, secret scrubbing. |
| **AI Diagnosis Provider Calls** | **PARTIALLY FUNCTIONAL (Offline Fallback)** | Multi-provider gateway + circuit breakers fully implemented; external live LLM calls require `GROQ_API_KEY` / `NVIDIA_NIM_API_KEY` (uses deterministic fallback otherwise). |
| **Settings & Members (`/app/settings/general`, `/app/settings/members`)** | **FULLY FUNCTIONAL (Except Email Invites)** | Live profile + workspace forms, member role updates, native `<dialog>` removal confirmation; outbound email invitations require an external mailer (`NOT IMPLEMENTED`). |
| **Billing & Usage (`/app/settings/billing`, `/api/organizations`, `/api/billing/checkout`)** | **PARTIALLY FUNCTIONAL (Requires Stripe Keys)** | Real organization quota meter and owner/admin checkout endpoint wired; live Stripe redirect requires `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`. |
| **Operational Telemetry & Security Audit Logs (`/app/integrations`, `/app/settings/security`, `/api/telemetry/*`)** | **FULLY FUNCTIONAL** | Persisted queue, AI gateway, pipeline telemetry, and RBAC-restricted audit trail backed by migration `0017`. |
| **Onboarding Tour & Contextual Guides** | **FULLY FUNCTIONAL** | Versioned PostgreSQL state, 10-stage cross-route tour, accessible spotlight, 14d/30d expiry rules. |
