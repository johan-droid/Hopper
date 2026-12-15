# Hopper — General Project Report

> **Repository:** `johan-droid/Hopper` (`main`)
> **Date:** December 15, 2026
> **Status:** Local verification gates green after the December 15, 2026 remediation pass (cookie-only auth, protected metrics, migration `0021`, route/a11y coverage, local restore drill); production deployment gated on external credentials (`Supabase`, `GitHub App`, `Stripe`) and production PITR.

---

## 1. Executive Summary

Hopper is an automated CI/CD failure diagnosis engine and SDLC lifecycle runner. It ingests failed GitHub Actions webhook events, persists them to a durable PostgreSQL outbox, streams and scrubs raw logs (capped at a 300 KB tail, stripping ANSI escapes and redacting credentials), normalizes volatile tokens into canonical SHA-256 failure fingerprints, scores flakiness across runs and branches, and generates root-cause diagnoses with actionable next checks via a multi-provider AI gateway (with deterministic local fallback).

---

## 2. Architecture & Stack

| Layer | Technology | Entry / Key Paths |
|---|---|---|
| **Frontend** | Next.js 16.5.0 (App Router, Turbopack), React 19, Tailwind CSS, TanStack Query v5, Zustand | `frontend/app/`, `frontend/src/features/` |
| **Backend API** | Node.js 20+, Express 4, TypeScript, Zod | `backend/src/server/app.ts`, `backend/src/server/index.ts` |
| **Database** | PostgreSQL 16 with `pgvector` (migrations `0001`–`0021`, 38 tables, `FORCE ROW LEVEL SECURITY` enforced) | `backend/supabase/migrations/` |
| **Queue & Outbox** | PostgreSQL durable outbox (`hopper_job_queue`, `hopper_job_dead_letters`) | `backend/src/queue/` |
| **AI Intelligence** | Multi-provider gateway (Groq, NVIDIA NIM, Anthropic, OpenAI, deterministic fallback) + 6-stage bounded orchestrator | `backend/src/lib/ai/gateway/` |
| **Auth & Billing** | GitHub OAuth (cookie-only browser session) + Supabase Auth; Stripe checkout & webhooks (`$0` Free, `$9` Pro, `$29` Team) | `backend/src/server/routes/auth.ts`, `billing.ts` |
| **Design System** | Locked Hallmark-compliant `modern-minimal` system (`design.md`) | `design.md`, `frontend/src/styles/globals.css`, `docs/design/HOPPER_DESIGN_SYSTEM.md` |

---

## 3. UI/UX & Hallmark Design Engineering

Hopper's frontend (`/` landing, `/login`, `/signup`, `/auth`, and `/app/*` authenticated workbench) was audited and redesigned using the Hallmark skill (`Nutlope/hallmark` @ `04977e15f3dfd6ee4b74c887dac3eb52665d6c92`) and locked in `design.md`:
- **Static & App Audit (`sloplint.mjs`):** `0 FAIL, 0 REFLEX, 0 WARN` across both marketing/auth (`15` files) and app scope (`35` files).
- **Responsive & Browser Verification:** Verified across `1440px`, `1280px`, `768px`, `390px`, and `360px` viewports with `0` horizontal overflow and `0` console/page errors.
- **Key Upgrades:** Eliminated tracked-caps eyebrows, decorative glow orbs, and donut gauges; introduced a typographic tabular Health Score verdict on Overview; separated AI hypothesis provenance from verified line-numbered log evidence on Investigations; aligned landing pricing limits (`30` / `250` / `1,000` runs/month) with `backend/src/lib/billing/quota-guard.ts`.

---

## 4. Verification Ledger

All automated checks passed on `main`:

| Gate | Command | Result |
|---|---|---|
| **Typecheck** | `npm run lint` | 0 errors (backend + frontend `tsc --noEmit`) |
| **Backend Tests** | `npm test` | 54/54 test files passed (385/385 tests) |
| **Frontend Tests** | `npm run test:frontend` | 7/7 test files passed (62/62 tests) |
| **Production Build** | `npm run build` | Clean (`tsup` backend + Next.js 16.5.0) |
| **E2E & Visual** | `npm --prefix frontend run test:e2e` | 105 passed, 1 skipped (desktop + mobile; includes route coverage and axe) |
| **Migrations** | `npm run migrate` ×2 | 21 migrations applied idempotently |
| **Restore drill** | local `pg_dump`/`pg_restore` | 202 ms / 531 ms, 38 tables, 38 RLS-enabled |
| **Hallmark Lint** | `sloplint.mjs` | 0 FAIL, 0 REFLEX, 0 WARN (50 files total) |

---

## 5. Remaining Gaps & Release Blockers

1. **External Production Credentials:** Live deployment requires provisioning `Supabase` (`SUPABASE_JWT_SECRET`, URL/anon keys), `GitHub App` (`GITHUB_APP_ID`, webhook secret, private key), and `Stripe` (`STRIPE_SECRET_KEY`, webhook secret, price IDs) — tracked in `docs/project/CURRENT_STATE.md` §4 and `docs/audit/FULL_STACK_AUDIT_REPORT.md`.
2. **Email Member Invitations:** Workspace members can be added/managed by profile ID, roles updated, and members removed cleanly; outbound email invitations remain unimplemented pending an external email provider.
