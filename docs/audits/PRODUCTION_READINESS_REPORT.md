# Hopper — Production Readiness & Onboarding Audit Report (`PRODUCTION_READINESS_REPORT.md`)

> **Branch:** `feat/onboarding-and-readiness` (based on `main` @ `8677d13`)  
> **Audit Date:** December 5, 2026  
> **Verdict:** **CONDITIONAL GO** (Code & local/CI verification complete; public launch gated on external SaaS credentials)

---

## 1. Executive Summary

Hopper's core CI/CD failure diagnosis engine, multi-tenant PostgreSQL + `pgvector` database with Row-Level Security, durable queue outbox, AI gateway, and Next.js dashboard have been audited, hardened, and extended with a production-grade **Interactive Onboarding, Spotlight Tour, Getting-Started Checklist, Contextual Help, and Adaptive Expiry/Suppression Engine**.

All local and isolated integration checks pass. Public production deployment remains gated on provisioning external SaaS credentials (`SUPABASE_JWT_PUBLIC_KEY` / `SUPABASE_JWT_SECRET`, `GITHUB_APP_PRIVATE_KEY` / `GITHUB_APP_WEBHOOK_SECRET`, and `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`).

---

## 2. Security & Database Remediations Completed

1. **Billing Checkout Authentication & Redirect Hardening (`HIGH` — Remediated)**
   - **Finding**: `POST /api/billing/checkout` in `backend/src/server/routes/billing.ts` previously lacked `requireAuth`, tenant membership checks, and origin validation on `successUrl` / `cancelUrl`.
   - **Fix**: Added `requireAuth`, Zod payload validation, organization/workspace membership verification, and strict origin allowlisting against `FRONTEND_URL` / `CORS_ALLOWED_ORIGINS`.
   - **Regression Test**: `backend/tests/billing-security.test.ts` (4 tests: 401 unauthenticated, 403 cross-tenant, 400 untrusted redirect origin, 200 authorized owner).

2. **User Profile Input Validation (`MEDIUM` — Remediated)**
   - **Finding**: `PUT /api/user/profile` in `backend/src/server/routes/users.ts` passed unvalidated `req.body` fields to the database repository.
   - **Fix**: Added `UpdateProfileSchema` (Zod bounds on `username`, `fullName`, `avatarUrl` http/https URL, and `bio`).

3. **Adaptive Onboarding State Isolation & RLS (`NEW` — Verified)**
   - **Migration**: `backend/supabase/migrations/0015_onboarding_guidance_state.sql` creates `user_onboarding_states` with partial unique indexes for user-global (`workspace_id IS NULL`) and workspace-scoped (`workspace_id IS NOT NULL`) records, plus `FORCE ROW LEVEL SECURITY` and `hopper_app` policies using `public.get_user_profile_id(auth.uid())` and `public.get_user_workspace_ids(auth.uid())`.
   - **API**: `GET /api/onboarding`, `PUT /api/onboarding`, `POST /api/onboarding/reset` in `backend/src/server/routes/onboarding.ts` enforce `requireAuth`, never trust client-supplied user IDs, and verify workspace membership.
   - **Regression Test**: `backend/tests/onboarding-api.test.ts` (6 tests including direct `SET LOCAL ROLE hopper_app` PostgreSQL RLS verification).

---

## 3. Adaptive Onboarding & Interactive Tour Architecture

- **Lifecycle & Suppression Engine (`frontend/src/features/onboarding/lifecycle.ts`)**:
  - Distinct states: `not_seen`, `shown`, `dismissed`, `skipped`, `completed`, `expired`, `superseded`.
  - Centrally configurable UTC expiry defaults (`ONBOARDING_EXPIRY_DEFAULTS`):
    - Welcome screen: once per user.
    - Completed tour / feature intro: never auto-repeats for that version.
    - Skipped tour: suppressed for 14 days.
    - Dismissed contextual note / feature intro: suppressed for 30 days (or until newer `guidanceVersion`).
    - Session frequency cap: maximum 1 automatic onboarding interruption per browser session.
  - Versioned `localStorage` fallback (`hopper.onboarding.v1.<userId>.<workspaceId>`) when API is offline/stubbed, synced to `/api/onboarding` when authenticated. (Limitation: offline fallback does not sync across devices until API connectivity is available.)
- **5 Real Product Tours (`frontend/src/features/onboarding/tourDefinitions.ts`)**:
  1. `workspace-tour.v1`: Hopper identity, workspace selector, sidebar nav, workspace health, trends, user menu.
  2. `github-setup.v1`: Minimal OAuth scopes (`read:user,user:email`), GitHub sync trigger, repository list.
  3. `understand-failures.v1`: Pipeline activity feed, filters/categories/signatures/flakiness, investigation link.
  4. `first-diagnosis.v1`: Investigations workspace, log input + secret scrubbing notice, manual diagnosis trigger.
  5. `integrations-settings.v1`: API runtime health, honest integration states, settings tabs.
- **UI Components**:
  - `OnboardingProvider.tsx`, `WelcomeModal.tsx`, `TourSpotlightOverlay.tsx` (4-pane dim backdrop keeping targets clickable, viewport-clamped desktop/tablet callouts, mobile bottom sheet, `prefers-reduced-motion` support, Escape/Tab keyboard support), `GettingStartedChecklist.tsx` (real-state-verified 6-task checklist), `ContextualHelp.tsx`, and `HelpHubModal.tsx` (restart tour, reopen checklist, toggle auto-tips, safe reset).

---

## 4. Verification Ledger & Environment Distinction

| Suite / Command | Environment | Result |
|---|---|---|
| `npm run lint` | Local (`tsc --noEmit` backend + frontend) | **PASS** (0 errors) |
| `npm test` | Local + Real PostgreSQL 16 + pgvector | **PASS** (46 files, 344+ tests) |
| `npm run test:frontend` | Local Vitest (`--no-cache`) | **PASS** (6 files, 52 tests) |
| `npm --prefix frontend run test:e2e` | Playwright Chromium (mocked `/api/**`, desktop + mobile) | **PASS** (4 files, 34 tests) |
| `npm run build` | Local (`tsup` + `next build`) | **PASS** (0 errors) |

---

## 5. Outstanding Blockers & Unresolved Risks

- **External Credentials (Production Blockers)**: Live GitHub App private key/webhook secret, live Stripe secret/webhook secret, and live Supabase JWT public key are not provisioned in local dev and must be configured in Vercel prior to public launch.
- **Known Functional Gaps (Honest UI)**:
  - `GET /api/failures/:failureId` does not exist yet (`FailureDetailPage.tsx` documents the contract and routes to Activity).
  - Workspace member invitations and profile editing form are not yet wired in Settings (`MembersPage.tsx` and `SettingsPage.tsx` honestly document these).
  - Ad-hoc diagnosis rate limiter (`adhocLimiterMap`) is in-memory per process instance.

---

## 6. Final Recommendation: **CONDITIONAL GO**

Approved for staging/preview deployment and further integration testing once external SaaS credentials (Supabase, GitHub App, Stripe) are provisioned in the target environment.
