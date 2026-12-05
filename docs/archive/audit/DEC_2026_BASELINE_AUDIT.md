# Hopper — Repository Baseline Audit (`BASELINE_AUDIT.md`)

> **Branch:** `feat/onboarding-and-readiness` (branched from `main` @ `8677d13`)  
> **Audit Date:** December 5, 2026  
> **Status:** Stage 1 Baseline Verified

---

## 1. Repository Architecture & Tech Stack

Hopper is an npm workspaces monorepo (`backend/`, `frontend/`, `scripts/`):

- **Frontend (`frontend/`)**: Next.js `16.5.0` App Router + React `19.3.1`, `react-router-dom` `7.18.5` (via `src/lib/router-compat.tsx` inside `/app/*`), TanStack Query `5.60.5`, Zustand `5.0.1` (`useUiStore`), Tailwind CSS `3.4.14`, Zod `4.6.7`, Lucide icons `0.456.0`.
- **Backend (`backend/`)**: Node.js 24, Express `4.21.1`, TypeScript `5.6.3`, PostgreSQL (`pg` `8.13.1`), Zod `4.6.7`, `@vercel/queue` `0.11.0`.
- **Database**: PostgreSQL 16 + `pgvector` (Docker locally, Supabase in production), 14 forward-only SQL migrations (`0001`–`0014`).
- **Testing**: Vitest `2.1.9` (backend + frontend unit/integration) and Playwright `1.65.0` (E2E + visual snapshots).

---

## 2. Baseline Verification Results

| Check | Command | Result | Notes |
|---|---|---|---|
| Preflight | `npm run doctor` | **PASS** (15 pass, 4 warn, 0 fail) | Local PostgreSQL 5432 healthy; live API/frontend not started during check |
| Typecheck | `npm run lint` | **PASS** (0 errors) | Both `backend` and `frontend` `tsc --noEmit` |
| Frontend Unit | `npm run test:frontend` | **PASS** (5 files, 43 tests) | Vitest `--no-cache` |
| Backend Unit/Int | `npm test` | **PASS** (44 files, 334 tests) | Real local PostgreSQL 16 + `pgvector` for DB/RLS/queue tests |
| Playwright E2E | `npm --prefix frontend run test:e2e` | **PASS** (3 files, 28 tests) | Mocked `/api/**` routes, desktop + mobile viewports |

---

## 3. Existing Application Components & Feature Maturity

| Feature Area | Status | Notes |
|---|---|---|
| **Authentication (GitHub OAuth / PAT / HttpOnly Cookie)** | **Fully Implemented** | Minimal scopes (`read:user,user:email`), HMAC-signed state, `hopper_session` cookie |
| **Workspaces & RBAC** | **Fully Implemented** | Create, list, switch, server-side role enforcement (`owner`, `admin`, `developer`, `viewer`) |
| **Member Invitations** | **Not Implemented** | Members list + role display work; invite creation has no backend endpoint (honestly noted in UI) |
| **Profile Editing** | **API-Only** | `PUT /api/user/profile` exists; `SettingsPage` is currently read-only |
| **Repositories & GitHub Sync** | **Fully Implemented** | List, filter, workspace linking, `/api/auth/github/sync` |
| **Overview Dashboard** | **Fully Implemented** | Health ring verdict, 7/14/30d failure trend, category mix, repeat-signature meters |
| **Pipeline Activity Feed** | **Fully Implemented** | Per-repo failure feed with time/status/search filters and inline log viewer |
| **Single Failure Detail (`/app/failures/:id`)** | **UI-Only / API Gap** | No `GET /api/failures/:id` endpoint; page explains contract and links to Activity |
| **Investigations & Ad-hoc Diagnosis** | **Fully Implemented** | Signature detail inspector + ad-hoc log diagnosis (`POST /api/diagnose/adhoc`) |
| **Diagnosis History & Reliability Trends** | **Fully Implemented** | Historical reports and derived trend charts |
| **Integrations Status** | **Fully Implemented** | Honest status distinction (`verified`, `unverified` server-side, `unavailable`) |
| **Billing & Stripe** | **Partially Implemented** | Checkout & webhook handlers exist; `/api/billing/checkout` lacks auth & URL validation (to be remediated) |
| **Onboarding / Tours / Contextual Help** | **Not Implemented** | Zero onboarding, spotlight tour, checklist, or contextual help primitives exist at baseline |

---

## 4. Security & Database Risks Identified at Baseline

1. **Unauthenticated Billing Checkout (`HIGH`)**: `POST /api/billing/checkout` in `backend/src/server/routes/billing.ts` does not enforce `requireAuth` or tenant membership, and accepts unvalidated `successUrl` / `cancelUrl` values.
2. **Unvalidated Profile Update Input (`MEDIUM`)**: `PUT /api/user/profile` in `backend/src/server/routes/users.ts` passes `req.body` fields directly to repository upsert without Zod length/format validation.
3. **Onboarding State Persistence (`GAP`)**: No server-side or client-side adaptive onboarding persistence exists yet.
4. **In-Memory Ad-hoc Limiter (`LOW`)**: `POST /api/diagnose/adhoc` uses an in-memory per-IP map (`adhocLimiterMap`), which resets across serverless cold starts.
5. **External Production Dependencies (`BLOCKED`)**: Production Supabase, GitHub App private key, and Stripe live credentials are not provisioned in local dev.
