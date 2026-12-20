# Hopper — Current Implementation Status & Verification Ledger (CURRENT_STATE.md)

> **Document Status:** Authoritative System Baseline  
> **Repository Branch:** `main`  
> **Last Verified:** December 20, 2026
> **Auditor / Architect:** Principal Software Engineer & Repository Maintainer  

> **UI Unification, Bug Fix & Dead-Code Cleanup Pass (2026-12-20):** Unified Landing (`/`), Auth (`/login`, `/signup`, `/auth`), and authenticated console (`/app/*`) onto one Obsidian/White + Emerald SaaS design system (`frontend/src/styles/tokens.css`, preserving raw `--lh-*` tokens strictly for `brand.tsx` pixel SVG marks). Fixed Light Mode `.hop-sidebar` contrast bug (removed forced dark-green sidebar fill, swapped `bg-lh-lime`/`text-lh-lime` to `bg-accent`/`text-accent`), fixed Light Mode `bg-inset` input legibility (`--surface-inset: 244 244 245` while keeping `.surface-inset`/`.hop-log-surface` dark), raised `--text-faint` contrast (`#848492` dark, `#62626E` light) to clear WCAG AA 4.5:1 everywhere, replaced retro hard-offset shadows/3px radii with SaaS radii (`6/8/12/16px`) and subtle hairline elevation, and replaced `"Field guide"` / `"Hopper Field Guide"` labels with `"CI Diagnostics"` / `"Hopper"`. Extracted `SidebarNavItem` so each sidebar link owns an isolated `useClickPulse()` state; added `hp-press`/`hp-row-press` to sidebar utility links, Topbar user/theme menu items, and `QuickStartStrip` links (with dismiss timer cleanup). Removed `hp-pop-in` overrides from `MotionDropdown` instances so `dropdown-exit` plays cleanly and updated `.dropdown-enter` to use `--ease-spring`. Upgraded `ThemeToggle.tsx` to sleek `--hp-*` controls (`Toggle theme` + `Use system theme`), rendered it on both `AuthScreen` and `LoginPage`, replaced `AuthScreen`'s duplicate `sanitizeRedirectPath` with the hardened import from `useSession.ts`, and added SSR pre-measurement active-tab background + click pulse to `AuthPipelinePreview`. Polished landing interactions (`InteractiveInspectorPreview` `sr-only` status live region, `<SlidingPillGroup>` tabs, `hp-press` + `hp-icon-pop` copy feedback; `HeroSection` auth-aware `Open Dashboard`; `LandingNav`, `FinalCtaSection`, `BentoFeaturesSection` `hp-press`), moved circular `::view-transition-new(root)` (`lh-theme-reveal`) into `motion.css`, removed `.hop-landing` from `LandingPage.tsx` and legacy CSS imports from `app/layout.tsx`, and pruned 13 dead legacy marketing files (`hero`, `how-it-works`, `diagnosis-demo`, `capabilities`, `integrations`, `pricing`, `problem`, `security`, `faq`, `cta-footer`, `reveal`, `tokens.css`, `landing.css`). Updated `theme-contract.spec.ts`, `public-routes.spec.ts`, `auth-dashboard-motion.spec.ts` (added Light Mode `/app/overview` axe + isolated sidebar click-pulse assertions), and refreshed `landing-mobile-linux.png`. Verified: `git ls-files backend/.env` empty; `npm run lint`; frontend 14 files / 108 tests; `npm run build` (24/24 routes); Playwright desktop + mobile **188 passed / 6 skipped / 0 failed** (including 4/4 updated `theme-contract.spec.ts`).

> **Auth + Dashboard UI & Tactile Hyper-Animation Upgrade (2026-12-20):** Added GPU-composited motion engine (`frontend/src/styles/motion.css`, imported in `app/layout.tsx`) with unified obsidian/emerald `--hp-*` palette tokens, spring/expo easings, pointer-origin click pulse, staggered entrance, pop-in, icon swap pop, cited log line flash, error alert nudge, smooth collapse, live ping, and full `prefers-reduced-motion` override. Added zero-dependency `MotionPrimitives.tsx` (`useClickPulse`, `ClickPulseOverlay`, `TactileButton`, `SlidingPillGroup`) and wired into shared `Button`, `IconButton`, `CopyButton`, `StatusDot`, `InlineNotice`, `MetricCard`, `DataTable`, and `NativeModal`. Rebuilt `/login`, `/signup` (`AuthScreen.tsx`), and `/auth` (`LoginPage.tsx`) into the 2-column split-stage SaaS layout with interactive `AuthPipelinePreview` (preserving GitHub OAuth, HttpOnly cookies, `503` logout retry banner, `409` identity conflict recovery, and dev-only sign-in gate). Wired tactile interactions across `Sidebar` (vertical sliding pill rail, collapse rotation, workspace switcher pop-in), `Topbar`, `CommandPalette` (isolated row pulse + `hp-pop-in`), `QuickStartStrip` (smooth `.hp-collapse` dismiss), `OverviewPage` & `ActivityPage` (staggered KPIs + sliding filter pills + arrow glide), `RepositoriesPage` & `RepositoryDetailPage` (live ping status dot + `hp-icon-pop`), and `LogViewer` / `SplitInspector` / `InvestigationPage` / `FailureDetailPage` (clickable cited evidence scroll + `.hp-line-flash`). Added `MotionPrimitives.test.ts` and `e2e/auth-dashboard-motion.spec.ts`, updated `public-routes.spec.ts`, `full-stack-flows.spec.ts`, and `onboarding.spec.ts`, and refreshed `login-*.png` baselines. Verified: secret scanner clean; `npm run lint`; frontend 14 files / 108 tests; `npm run build` (24/24 routes); Playwright desktop + mobile **186 passed / 6 skipped / 0 failed** (0 `axe-core` violations across dark & light `/`, `/login`, and authenticated routes; reduced motion clean).

> **Bento Box Landing Page Redesign (2026-12-20):** Rebuilt `/` into the scoped `.lp-root` Bento Box SaaS landing page (`landing-theme.css` imported in `app/layout.tsx`, `globals.css` cleaned of invalid nested rules, `viewport.colorScheme` declared) preserving `/login` field-guide tokens and `.hop-landing` semantic contract. Added sticky minimal `LandingNav` (auth-aware `Open Dashboard` vs `Sign in`/`Get Started`, compact theme toggle, mobile Escape-dismissible menu), editorial `HeroSection` with faint radial dot mask (no orbs/purple gradients), `InteractiveInspectorPreview` (3 keyboard-navigable `role="tablist"` presets with always-dark scrubbed log pane, inline `<code>` diagnosis chips, copy prompt/markdown with `aria-live="polite"` status), flush 7-tile `BentoFeaturesSection` (`7+5 / 5+7 / 4+4+4` desktop `lg:grid-cols-12`, `6 / 3+3 / 6 / 3+3 / 6` tablet `md:grid-cols-6`), `HowItWorksSection`, `SecurityTrustStrip`, `FinalCtaSection`, and semantic `<footer>` `LandingFooter`. Fixed Tailwind `colors.base` collision on `sm:text-base` and keyboard-focusable horizontal scroll regions caught by Playwright `axe-core`. Added `frontend/e2e/landing-bento.spec.ts`, updated `marketing.spec.ts`, `public-routes.spec.ts`, and `visual.spec.ts`, and refreshed desktop/mobile `landing.png` baselines. Verified: secret scanner clean; `npm run lint`; frontend 13 files / 104 tests; `npm run build`; Playwright desktop + mobile **178 passed / 6 skipped / 0 failed** (0 axe violations in both dark and light modes, 0px horizontal overflow at 390/768/1440, 0 console/page/hydration errors).

> **Wave 7 runtime and migration database separation (2026-12-20):** Runtime pools now prefer the pooled least-privilege `DATABASE_URL` and fail closed in production when it is absent, even if `DIRECT_URL` is present. The migrator and optional seed command use a separate short-lived pool selected from `DIRECT_URL`; production migrations require that direct URL, while local development retains its fallback. The CLI no longer probes the runtime pool before applying migrations. Root/backend env templates and the Vercel variable register now document the runtime, migration, encryption, metrics, AI deadline, and frontend API URL settings. Added executable `smoke-test-prod.sh` with health-contract checks, cookie Origin handling, revocation checks, and opt-in side-effecting cron calls; `VERCEL_CURL=1` lets it run through Vercel Deployment Protection. Verified: `npm run lint`; backend 66 files / 479 tests; frontend 13 files / 104 tests; `npm run build`; Playwright 172 passed / 4 skipped; lifecycle 8/8; `bash -n smoke-test-prod.sh`. Live production smoke via Vercel CLI: 10 passed, 0 failed; API health reported `healthy`. Authenticated metrics/diagnosis/logout checks were skipped because production secrets and a throwaway session cookie were unavailable; side-effecting cron calls were not run.

> **Wave 6 frontend polish & browser verification (2026-12-20):** Overview and Activity now lead with real-data triage KPIs, query-backed filters, scannable failure evidence, and no-data actions. Investigation, failure detail, and diagnosis history use responsive split inspectors with scrubbed line-numbered logs, highlighted evidence, copy actions, confidence, and explicit AI/cache/heuristic provenance; historical provenance is labeled as unavailable when it was not retained. Repository and repository-detail views expose sync health, timestamp, failure count, Sync Now, and reauth recovery; Trends prioritizes recurring signatures and links back to details. Shell, settings, integrations, and feedback surfaces share the same responsive hierarchy, role-aware workspace navigation, focus treatment, and light/dark tokens. Playwright starts the just-built production app for each suite, avoiding stale chunk reuse. Verified: `npm run lint`; frontend 13 files / 104 tests; backend 66 files / 476 tests; `npm run build` (Webpack, 24 Next.js routes); lifecycle 8/8; Playwright desktop + mobile 172 passed / 4 skipped / 0 failed. The core-route browser sweep found 0 console errors, 0 uncaught page errors, and 0 hydration mismatches; axe checks passed on desktop and mobile. Backend source was unchanged.

> **Wave 5 frontend hardening & shell upgrade (2026-12-20):** Completed the first frontend pass. The API client now parses the unified `{ success: false, error: { code, message, details? }, requestId }` envelope into one `ApiError` with status helpers and request IDs, honours caller `AbortSignal` cancellation alongside timeouts, registers a single 401 sign-out handler, and no longer exposes retired PAT/dev token login methods to the UI (dev sign-in is local-development only). Query hooks pass TanStack Query signals to requests; workspace switching validates membership, rolls back/recoveries to the canonical workspace on 403/404/409, and onboarding fetches only for verified joined workspaces. Logout 503 `SESSION_REVOCATION_UNAVAILABLE` clears local state immediately and surfaces a one-click Retry Sign Out banner; OAuth 409 identity-conflict/unverified-email errors render recovery guidance. Route failures distinguish 400 invalid IDs from 404 missing records, 5xx errors surface request IDs, and 413/429 preserve pasted logs. Feedback/security attachments validate extension-to-MIME agreement and preserve original extensions. The App Shell now focuses primary navigation on Overview, Investigations, Repositories, and Reliability; secondary/admin surfaces sit in a compact utility group; `Cmd/Ctrl + K` switches joined workspaces and opens instant log diagnosis; a dismissible real-progress Quick Start strip offers side-by-side GitHub connect/reconnect and instant diagnosis paths; workspace chrome shows role and sync health. Verified: root lint clean; frontend 12 files / 99 tests passed; backend 66 files / 476 tests passed; build clean.

> **Wave 4 backend hardening (2026-12-20):** Completed the remaining API, upload, DB/migrator, observability, and CLI pass. Mixed repository/telemetry ownership checks now use `COALESCE(r.workspace_id, o.workspace_id) = $1`; repository, failure, signature, onboarding, and audit routes validate identifiers and bounds; signature/repository log and cached diagnosis fields are scrubbed. Onboarding requires verified workspace membership even for public workspaces. Attachment validation requires extension/MIME/magic-byte agreement, and admin feedback/security `ILIKE` searches escape wildcards. Telemetry enforces an event-name/category allowlist and bounded metadata; alert dispatch SSRF validation is fail-closed by default and errors are scrubbed; metrics errors are scrubbed. The DB pool sets bounded statement/query timeouts; the migrator serializes on a session advisory lock and wraps migrations in transactions except `CREATE INDEX CONCURRENTLY`; migration `0030` adds unique active-period indexes for global/organization budget ledgers with atomic `ON CONFLICT` handling in the controller. Deterministic fallback embeddings are never persisted into pgvector or compared with provider vectors; callers degrade to exact fingerprint lookup. CLI/rotation scripts scrub errors and avoid inline password SQL. Verified: lint clean; backend 66 files / 476 tests passed; frontend 9 files / 75 tests passed; build clean; lifecycle 8/8.

> **Wave 3 backend hardening (2026-12-20):** Hardened parsing, secret scrubbing, AI gateway limits, tenant-scoped diagnosis cache, and the ad-hoc contract. `secret-scrubber.ts` now redacts API-key headers and service-role keys, and private-key blocks use a bounded body to avoid pathological scans. `ci-log-pipeline.ts` bounds oversized raw logs before ANSI/secret regex work. `diagnosis-cache.ts` requires a repository/tenant `scopeKey` and rejects cross-scope candidates; `intelligence.engine.ts` passes `repoId` and evaluates cache freshness from the pre-increment `last_seen_at` so an old cached diagnosis cannot be refreshed by an occurrence bump. `diagnostic-report.repository.ts` scopes recent reports with `COALESCE(r.workspace_id, o.workspace_id)`. `gateway.ts` enforces one overall request deadline across retries and failover, and `scrubMessages` applies full secret scrubbing; `embeddings.ts` adds a request timeout, vector validation, and sanitized errors; `tool-registry.ts` rejects oversized arguments and respects workflow aborts. Deterministic diagnoses are always labeled `isFallback: true` with a heuristic fallback reason. `POST /api/diagnose/adhoc` resolves the active workspace/organization for budget scoping and returns stable `requestId`, `source`, `rootCause`, `confidence`, `evidence`, and `suggestedFix` fields alongside the existing diagnosis payload; the UI treats `provider: 'deterministic'` as fallback. Verified: lint clean; backend 65 files / 470 tests passed; frontend 9 files / 75 tests passed; build clean; lifecycle 8/8.

> **Wave 2 backend hardening (2026-12-20):** Closed async-execution and GitHub-integration gaps. Last-owner demotion/removal is now atomic inside a transaction serialized by a per-workspace advisory lock; demoting the explicit owner transfers ownership to a remaining owner, and two concurrent requests on the last two owners return one `200` and one `409` (`workspace.repository.ts`, `workspaces.ts`). Durable queue claims stay `FOR UPDATE SKIP LOCKED`; processing leases are renewed by a heartbeat during long jobs, completion/failure is fenced by worker ownership, retry backoff adds bounded positive jitter, and expired locks at the attempt ceiling are written to `hopper_job_dead_letters`. Migration `0029` also fixes `hopper_begin_webhook_delivery` so an expired lease or retryable row at the attempt budget dead-letters instead of being re-claimed forever. GitHub API client refreshes an installation token once on `401` and replays the request. Organization/repository upserts use first-link-wins workspace assignment so a sync in one tenant cannot reassign another tenant's linked GitHub resources. Verified: backend lint + build clean; backend 64 files / 459 tests passed; frontend 9 files / 75 tests passed.

---

## 1. Executive Summary

Hopper is a fully functional, verified, and architecturally consolidated multi-tenant CI/CD failure diagnosis engine. The core application logic, database schemas, background workers, security verifiers, and user interfaces are completed, typechecked, and verified by automated test suites.

The local development environment is 100% self-contained (requiring only PostgreSQL 16 + pgvector via Docker). Application code and CI gates are complete. The December 2026 remediation pass closed the browser-token, production-mock-AI, route-coverage, accessibility, observability, retention, and local restore-drill gaps. Production readiness is **not** established: deployment, live provider/integration runs, production Supabase PITR, and alert delivery remain unverified. See `docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md`.

> **December 15, 2026 remediation update:** CI PostgreSQL compatibility roles (`anon`, `authenticated`) are provisioned idempotently before migrations in disposable CI containers via `scripts/ci/bootstrap-pg-roles.mjs` (refuses `NODE_ENV=production`); `0025_sync_credential_lifecycle.sql` + `workspace-sync.repository.ts` + `github-sync.processor.ts` retain staged AES-256-GCM credentials across transient/retryable failures and worker crashes, fence concurrent syncs via `active_sync_request_id`, and clear credentials only on confirmed completion, explicit revocation, exhausted retries, or `reauth_required` (`401`/`403`); `POST /api/auth/sync` is now durable-async (`202 Accepted`, `409` on active/reauth, never reads raw tokens from frontend); `feedback-system.spec.ts` scopes security disclosure assertions to the semantic `Security disclosure details` region. Verified counts: backend 56 files / 403 tests, frontend 8 files / 65 tests, Playwright 119 passed / 1 skipped, build clean.

> **System tour v4 (chapter restructure):** the flat 13-stage guided tour was rebuilt into a **7-chapter, 26-step learning journey** (`workspace-tour.v1` v4): Welcome → Dashboard & Workspace → Repositories & GitHub → Failure Intelligence → Diagnosis & Developer Workflow → Feedback & Support → Personalization & Productivity. New steps cover what Hopper does not do, bounded log extraction & secret scrubbing, flaky-test limitations, reading diagnosis confidence/uncertainty, sticky PR comments, feedback categories & private security disclosure, themes, and the command palette. `TourSpotlightOverlay` gained a chapter overview navigator, skip-chapter navigation, segmented chapter progress, direction-aware animated step content, a fade+double-pulse spotlight reveal (opacity/transform only, central motion tokens, no new animation dependency), resize re-centering, and a **non-blocking** spotlight backdrop (users can operate the app mid-tour; Escape yields to other dialogs first). Persistence: per-step checkpoints resume after reload; `introducedIn` flags + `computeVersionUpgradeStartIndex` auto-offer only the new chapters to users who completed v3, exactly once per version. Targets added: `feedback-button`, `command-palette-button`, `diagnose-result`. Coverage: `frontend/src/features/onboarding/tourDefinitions.test.ts` (new), updated `lifecycle.test.ts`, new `e2e/tour-chapters.spec.ts` (10 tests, desktop+mobile), updated `onboarding.spec.ts`. See `docs/SYSTEM_TOUR.md`.

> **Latest remediation update (December 16, 2026):** Completed deep remediation & dead-code reduction: (1) P0 PostgreSQL TLS downgrade fix (`backend/src/db/client.ts`) rejecting `sslmode=disable`/`allow`/`prefer`/`no-verify` on managed hosts (`supabase.co`, `supabase.com`, `neon.tech`) in production via exact suffix matching (`db-tls.test.ts`); (2) P1 `/api/health` now includes `queue.isHealthy` in `isOverallHealthy` and disables response caching when degraded (`health-api.test.ts`); (3) P1 free-product completion (`0028_drop_commercial_quota_columns.sql` drops `monthly_run_limit`, `runs_used_this_period`, `billing_period_reset_at`; `PlanTier = 'free'`; `free-product.test.ts`); (4) P1 queue consolidation onto the PostgreSQL outbox + `/api/cron/queue-drain` (removed dead `transport.ts` & `@vercel/queue`, leaving 0 prod dependency advisories); (5) P1 shared `fetchWithBoundedRetry()` in `diagnose.ts`, `tenant-context.test.ts` RLS `auth.uid()` check, removal of dead `evaluation/` modules + `WorkflowVisualizer.tsx` + `@vercel/analytics` + 123 obsolete PNG screenshots.

> **Final closure verification (December 16, 2026):** Fixed `seed.sql` after migration `0028` (ISSUE-034), enforced verified TLS for all non-loopback production PostgreSQL hosts (ISSUE-035), removed unused dependencies (`chalk`, `@vercel/node`, `@supabase/ssr`, `dompurify`, `@types/dompurify`; ISSUE-036), replaced the landing page's leftover paid-tier pricing grid with a single free-product panel (ISSUE-037), and reconciled current docs with the free product model. Verified on the final tree: backend 60 files / 414 tests, frontend 9 files / 75 tests, Playwright 146 passed / 4 skipped / 0 failed, `npm run test:local` 48/48, `npm run test:prod` (compiled start-prod.mjs SIGINT + SIGTERM, real outbox job, zero orphans), `npm run doctor` 16 passed / 3 warnings / 0 failures, `npm run verify` clean. Architectural limitation retained and documented: API authorization is the primary tenant boundary; pooled API queries do not set a JWT claim, so RLS is defense-in-depth (`docs/security/SECURITY_OVERVIEW.md` §3.1). Production-only behavior (live Vercel schedule invocation, managed Supabase CA/TLS, live GitHub App/AI calls) remains NOT VERIFIED without production credentials.

> **Batch 3 AI gateway hardening (2026-12-17):** The AI runtime now has one budget ownership boundary: `AiBudgetController` owns durable row-locked ledger reservation, settlement, idempotency replay validation, expiry reconciliation (`FOR UPDATE SKIP LOCKED`), and confirmed-zero vs `usage_unknown` failure accounting; `QuotaManager` is the sole gateway admission/settlement boundary with typed diagnostic codes (`budget_exceeded`, `ledger_unavailable`, `pricing_missing`, `idempotency_conflict`, `budget_rejected`) and sanitized errors. Gateway reservations are reconciled on provider failure, timeout, overload, invalid output, and unexpected exits. Provider adapters enforce per-attempt `AbortSignal` timeouts, bounded response parsing (2 MB cap), and API-key/header/URI redaction in errors, health records, and telemetry. Retry classification only retries transient failures (`429`, `502`, `503`, `504`, network reset/timeout) with bounded backoff/jitter and `Retry-After`; `400`/`401`/`403`/`404`/`422` fail fast with zero retries. `CircuitBreaker` bounds half-open probes to one and hydrates stale/invalid state safely, `Bulkhead` releases permits in `finally`, and breaker transitions persist best-effort to `ai_circuit_breakers`. Gateway/orchestrator fallbacks never mask failures: results and telemetry carry `fallbackReason`, `attemptedProviders`, `failureCodes`, and per-attempt traces. `OutputValidator` uses the shared grounding validator, prompt budgeting derives from `model-registry.ts` context/output limits, and orchestration/tool execution enforces hard deadline, model, tool, and iteration bounds. Unwired pre-registered tasks in `task-registry.ts` are explicitly quarantined contract taxonomy (only `failure.diagnose` and `ai.repair_output` are wired). Verified: backend lint + build clean, 4 targeted AI suites 49 tests, full backend suite 63 files / 444 tests, 0 failures/skips/unhandled.

> **Wave 1 security hardening (2026-12-20):** Closed HTTP middleware, session-revocation, multi-tenant/RBAC, and GitHub webhook gaps. Auth middleware enforces UUID JWT `sub`, fail-closed revocation lookup (`503` when lookup unavailable), verified-identity profile resolution, and single-source `ensureActiveWorkspace` bootstrap (advisory-locked idempotent personal workspace; stale/foreign `current_workspace_id` repaired). OAuth state is cookie-bound and single-use; callback returns cookie-only JSON (no token in body); `/api/auth/github/token` is retired in production without the internal service key. Workspace routes block unlinked-org claiming (403), enforce optimistic org-link concurrency (`409`), role-escalation guards on member add/update (`403`), and last-owner retention (`409`). Webhook ingress verifies HMAC-SHA256 over the exact raw request body before claiming the delivery lease, so ignored/replayed deliveries are deduplicated and tampered/invalid signatures return `401`. Error envelopes are structured and secret-scrubbed. Verified: `npm --prefix backend run lint` clean; full backend suite 63 files / 448 tests passed, 0 failures/skips/unhandled.

> **Credential-literal sanitation & CI visual baseline refresh (2026-12-17):** Replaced hardcoded mock/dev JWT, GitHub App/OAuth, provider-key, and synthetic GitHub token literals with explicit placeholders (`CHANGE_ME_*`, `placeholder-github-*`) or deterministic synthetic helpers across source, env templates, CI, and tests. Dev JWT default is synchronized across `backend/src/server/middleware/auth.ts`, CI env, templates, and production-parity local tests; synthetic GitHub tokens are recognized by `fetchGitHubUser`, `GitHubSyncService`, `log-fetcher`, and `pr-reporter`; provider/embedding mock gates reject both `mock` and `placeholder` keys; `scripts/ci/verify-no-committed-secrets.py` undefined-branch bug removed. Refreshed landing Playwright snapshots (desktop 1440×7116, mobile 390×10396) after the layout change. Verified: lint, backend 63 files / 444 tests, frontend 9 files / 75 tests, build, Playwright 146 passed / 4 skipped, lifecycle 8/8, secret scanner + gitleaks clean.

> **Architecture note:** Hopper runs on Vercel (`vercel.json` multi-service routing), Next.js 16 App Router (`frontend/app/**`), and Express + PostgreSQL durable outbox with scheduled `POST /api/cron/queue-drain` (`backend/src/server/routes/cron.ts`). Cloudflare, Redis, BullMQ, Stripe Billing, and `@vercel/queue` are retired and removed.

> **Hallmark bento pass (December 5, 2026):** `/` and `/login` (and the shared
> `/signup` gateway) were rebuilt at full depth with the Hallmark skill,
> `theme: brand` — the emerald/graphite palette, type and tokens are unchanged,
> only composition is. The landing hero now fills the viewport as a bento (lead
> tile + live sample diagnosis + facts row) and the auth screen is an action tile
> beside a grant/private panel. No API call, redirect, RBAC rule, error state or
> test-asserted copy changed; a colour-token collision (`text-base` emits
> `surface-base`) was fixed, and the demo's hydration mismatch (#418) was removed.
> See `docs/design/HOPPER_DESIGN_SYSTEM.md` §6.1 and `frontend/.hallmark/`.

> **Landing identity pass (December 15, 2026):** `/` was rebuilt again as its own
> brand surface: warm paper, forest bands, and an original pixel-art grasshopper
> mark (`frontend/public/brand/`, `brand.tsx`). The palette and utility layer live
> in `frontend/src/features/marketing/tokens.css` and `landing.css`, scoped to
> `.hop-landing`, so `:root --accent` and every authenticated surface keep the
> emerald/graphite ladder (`marketing.spec.ts` still asserts `16 185 129`). New
> `#security` section; nav, hero specimen plate, capabilities bento, pricing,
> FAQ, CTA and footer restyled; favicon/Apple icon/OG image replaced. Copy facts,
> anchors, demo `data-*` hooks and pricing numbers are unchanged.
>
> **Login on the brand surface (December 15, 2026):** `/login` and `/signup`
> (`AuthScreen.tsx`) now use the same `.hop-landing` tokens, with semantic
> surface/panel pairs in `tokens.css` so a **white ↔ black theme toggle** can flip
> the page while keeping the specimen panel dark. The toggle persists in
> `localStorage` (`hopper_auth_theme`) and, where the View Transitions API is
> available and motion is allowed, reveals the new theme as a circle growing from
> the button; reduced motion switches instantly. `:root --accent` is untouched.
>
> **Theme & visual remediation (December 16, 2026):** `useResolvedTheme()` now
> returns the SSR-stable value until mount, removing the React #418 hydration
> mismatch that fired on `/login` and `/signup` under a light OS appearance.
> The theme control was extracted to `marketing/ThemeToggle.tsx` and is shared
> by the auth gateway and the landing navigation; `.hop-landing` now carries
> `data-theme`, so its dark-band/native-UI tokens and `color-scheme` follow the
> stored preference. The landing keeps its paper field-guide identity in both
> themes. Light console ambient layers are dimmed and the chart fill is softer
> (`--chart-fill-opacity`). The single theme store remains `hopper.ui` — the
> earlier `hopper_auth_theme` key is retired and never reintroduced. See
> `docs/design/HOPPER_DESIGN_SYSTEM.md` §11.

> **Layered UI transformation (December 5, 2026):** the frontend was rebuilt on
> an explicit depth ladder (ambient → structure → surfaces → focus → floating →
> feedback) with a new token layer, `Card` variants and redesigned overview and
> diagnosis surfaces. All API calls, workspace scoping, test suites and the
> honest-unavailable pattern are preserved; no data is fabricated and no
> animation dependency was added. See `docs/design/EXISTING_UI_AUDIT.md` §9,
> `docs/design/HOPPER_DESIGN_SYSTEM.md` §2–§5, and the before/after captures in
> `docs/design/screenshots/`.

---

## 2. Capability Implementation Matrix

> **Batch 1 core diagnosis hardening (2026-12-17):** diagnosis is now split into a compatibility facade and prompt, grounding/JSON parsing, provider runner, deterministic fallback, and cache selection modules. Every `synthesizeDiagnosis` result is schema validated and grounded before returning; prompt inputs are bounded, delimiter-neutralized, and scrubbed. The parser/slicer/fingerprint pipeline is used by worker lock and ad-hoc routes. Flakiness classification accepts timestamped observations and deliberately returns insufficient data when only aggregated database counters are available. The database has `first_seen_at`/`last_seen_at` and aggregate counters, but no per-occurrence observation timestamps; therefore a true 30-day sample count cannot be reconstructed from persisted history.

> **Batch 2 CI pipeline hardening (2026-12-17):** verified and landed across the queue, GitHub, log, PR-reporting, and alert paths. (1) Rate limiter admission and header reconciliation are atomic/monotonic (single conditional PostgreSQL upsert, real-response reset ownership, success clears the consecutive throttle streak). (2) Webhook ingress requires a valid non-empty `X-GitHub-Delivery` id; dead-letter/retry delivery states are explicit. (3) Outbound GitHub redirects are SSRF-validated at every hop under one shared attempt deadline, and cross-origin redirects strip `Authorization`, `Cookie`, and `Proxy-Authorization` (webhook fetchers use `redirect: 'error'`). (4) Log fetching uses a bounded head+tail stream buffer (never materializes unbounded responses) and classifies HTTP 410 as `PermanentJobError` and retryable/202 responses as `TransientRetryableError`. (5) PR comment rendering escapes untrusted markdown/HTML, validates run/dashboard URLs, bounds output to 60,000 chars, and displays grounding verification status. (6) Queue error classification dead-letters permanent errors (`PermanentJobError`, Zod poison payloads, non-retryable 4xx) on the first attempt and preserves transient retry-after delays; Slack alert failures return a non-throwing `{status:'failed', warning}` outcome surfaced as `deliveryWarning`.
>
> **Known schema limitation (timestamped pass observations):** `workflow_failures` persists `failed_at` for failure occurrences, while retry-pass success events are enqueued/processed without persisting a per-occurrence pass timestamp (no observation history table/column). Aggregate `failure_signatures` counters plus `first_seen_at`/`last_seen_at` therefore cannot reconstruct 30-day alternating pass/fail flakiness history; the engine returns `insufficient_history`/`insufficient_data` instead of inventing samples. Full 30-day alternating pass/fail classification requires a dedicated future migration (`0029_*`) recording timestamped pass and fail observations.

| Subsystem / Capability | Status | Implementation Evidence | Verification Method |
|---|:---:|---|---|
| **GitHub Webhook Ingress** | **WORKING** | `backend/src/server/routes/webhooks.ts` | Constant-time HMAC-SHA256 test in `webhook.test.ts` |
| **Durable Job Outbox** | **WORKING** | `backend/src/queue/job-store.ts` | PostgreSQL `SKIP LOCKED` test in `queue.test.ts` |
| **Log Slicing & Parsing** | **WORKING** | `backend/src/lib/parser/log-slicer.ts` | Tail 300KB window slicing tested in `parser.test.ts` |
| **Secret Redaction** | **WORKING** | `backend/src/lib/parser/secret-scrubber.ts` | AWS/GitHub token regex scrubbing in `scrubber.test.ts` |
| **Failure Fingerprinting** | **WORKING** | `backend/src/lib/parser/fingerprinter.ts` | Dynamic token normalization in `fingerprint.test.ts` |
| **Bayesian Flakiness Engine**| **WORKING** | `backend/src/lib/moat/flakiness-engine.ts` | 4-signal heuristic scoring in `flakiness.test.ts` |
| **Multi-Provider AI Gateway** | **WORKING** | `backend/src/lib/ai/gateway/`, `backend/src/lib/ai/budget-controller.ts` | Groq & NVIDIA NIM adapters, typed quota diagnostics, strict retry/abort, circuit breaker/half-open probe, bulkhead release, fallback telemetry (`ai-gateway.test.ts`, `ai-provider-reliability.test.ts`, `ai-budget-controller.test.ts`, `ai-gateway-hardening.test.ts`) |
| **Agent Orchestrator** | **WORKING** | `backend/src/lib/ai/gateway/orchestration/` | Bounded 6-stage workflow with hard deadline/tool/model/iteration caps, shared grounding validation, bounded repair path, and explicit fallback telemetry (`ai-gateway.test.ts`, `ai-gateway-hardening.test.ts`) |
| **Sticky PR Reporting** | **WORKING** | `backend/src/lib/github/pr-reporter.ts` | Comment upsert & gating tested in `pr-reporter.test.ts` |
| **Workspaces & RBAC** | **WORKING** | `backend/src/server/routes/workspaces.ts` | Multi-tenant tests in `workspace-api.test.ts` |
| **Row-Level Security (RLS)** | **WORKING (defense-in-depth)** | `backend/supabase/migrations/0005`, `0011`, `0016`, `0017` | Cross-tenant rejection & fail-closed BOLA checks in `security-tenant-isolation.test.ts` + `full-stack-integration.test.ts`; RLS coverage + revoked `anon`/`authenticated` grants in `rls-coverage.test.ts`. Runtime-role tests set a JWT claim; pooled API queries do not, so API authorization is the primary boundary. |
| **Single Failure & Org APIs** | **WORKING** | `backend/src/server/routes/{failures,organizations,signatures,dashboard}.ts`, `frontend/src/features/failures/FailureDetailPage.tsx` | Tenant-verified `GET /api/failures/:failureId`, `GET /api/organizations`, SHA-256 signature hash resolution, batched dashboard queries |
| **Operational Telemetry & Audit** | **WORKING** | `backend/supabase/migrations/0017_audit_logs_and_telemetry.sql`, `backend/src/lib/telemetry/event-recorder.ts`, `backend/src/server/routes/telemetry.ts` | Scrubbed workspace telemetry + owner/admin-gated audit logs + 90-day cron pruning (`full-stack-integration.test.ts`) |
| **Envelope Credential Encryption** | **WORKING** | `backend/src/lib/security/credential-crypto.ts` | AES-256-GCM authenticated encryption + key rotation verified in `full-stack-integration.test.ts` |
| **Editable Settings & Members** | **WORKING** | `frontend/src/features/settings/{SettingsPage,MembersPage,SecurityPage}.tsx`, `Sidebar.tsx`, `NativeModal.tsx` | Live profile/workspace editing, native `<dialog>` workspace creation & member removal modals, free-product settings route checks (`full-stack-flows.spec.ts`) |
| **Serverless OAuth State** | **WORKING** | `backend/src/server/routes/auth.ts` | HMAC-signed state tested in `github-auth-sync.test.ts` |
| **Free Product Model** | **ENFORCED** | `backend/src/db/types.ts`, migrations `0026` & `0028` | Hopper is currently free to use; Stripe/commercial tiers/quotas removed (`free-product.test.ts`) |
| **PostgreSQL TLS & Health Gate** | **WORKING** | `backend/src/db/client.ts`, `backend/src/server/app.ts` | Managed-host TLS downgrade rejection (`db-tls.test.ts`); `isOverallHealthy` includes DB, coordination & queue (`health-api.test.ts`) |
| **Next.js 16 App Router** | **WORKING** | `frontend/app/` (20 build routes) | `next build` compilation check (0 errors) |
| **Marketing Landing Page** | **WORKING** | `frontend/src/features/marketing/` (sections in `landing/`, `tokens.css`, `landing.css`, `brand.tsx`) | Own brand surface: paper/forest/lime tokens scoped to `.hop-landing`, pixel grasshopper mark + wordmark + favicon/OG assets in `frontend/public/brand/`, hero specimen plate with the live `DiagnosisDemo`, `#security` section, pricing/FAQ/CTA/footer restyled; `sloplint --kept` 0 FAIL (1 pre-existing WARN), lint + vitest (58) + backend (375) + `next build` + Playwright (79) pass |
| **Overview Dashboard (health-led)** | **WORKING** | `frontend/src/features/overview/OverviewPage.tsx`, `overview/health.ts`, `frontend/src/components/ui/Chart.tsx` | Graph-first redesign: health verdict + ring, area trend chart with 7/14/30-day window, stacked category band, repeat-signature meters; dependency-free SVG charts with sr-only data tables; verdict logic unit-tested in `health.test.ts`; tsc + vitest (43) + `next build` + Playwright app-shell/visual suites pass |
| **Login Page (GitHub OAuth)** | **WORKING** | `frontend/app/login/page.tsx`, `frontend/src/features/auth/AuthScreen.tsx` (Next-native) | "Sign in with GitHub" over `/api/auth/github`, code exchange, sanitized redirect; public brand surface (paper/forest/lime, pixel grasshopper specimen panel) with a persisted white ↔ black theme toggle (View Transition circle reveal, reduced-motion fallback); tsc + vitest + Playwright pass |
| **HttpOnly Cookie Sessions** | **WORKING** | `backend/src/server/routes/auth.ts`, `frontend/src/features/auth/useSession.ts`, `frontend/src/features/auth/tokenStore.ts` | Cookie-only browser flow; OAuth callback JSON carries no token; legacy localStorage JWT purged/ignored; sign-out clears query cache and workspace selection (`auth.test.ts`, `auth.spec.ts`, `github-auth-sync.test.ts`) |
| **Protected Observability Metrics** | **WORKING** | `backend/src/server/routes/metrics.ts`, `backend/src/lib/observability/http-metrics.ts` | `/api/metrics` requires `METRICS_TOKEN`/`CRON_SECRET`; returns HTTP latency/status, DB health, queue/dead letters, AI gateway 24h, alerts, proposed SLOs (`metrics-api.test.ts`) |
| **Extended Retention** | **WORKING** | `backend/supabase/migrations/0021_extended_operational_retention.sql`, `backend/src/lib/telemetry/event-recorder.ts` | Bounded 90-day pruning for GitHub audit events, dead letters, stale rate limits; invoked by cron (`cron-api.test.ts`) |
| **Adaptive Onboarding & Tours** | **WORKING** | `backend/src/server/routes/onboarding.ts`, `backend/supabase/migrations/0015_onboarding_guidance_state.sql`, `frontend/src/features/onboarding/` | Welcome modal with pixel-art `HopperMark` & `~4 min` badge, 13-stage cross-route spotlight tour + context-aware completion screen, optional interactive checkpoints with skip, Settings → General tour restart card, keyboard nav (`ArrowRight`/`ArrowLeft`/`Escape`/`Tab`) with input guard, contextual first-visit banners (`ContextualGuideBanner`), real-state checklist, 14d/30d UTC suppression/expiry, user-isolated persistence including per-user in-progress tour step (`onboarding-api.test.ts`, `lifecycle.test.ts`, `onboarding.spec.ts`, `dashboard-transformation-and-tour.spec.ts`) |
| **Tenant-Local Postgres Context** | **WORKING** | `backend/src/db/client.ts` | `withTenantContext`/`withWorkspaceContext` transaction-local claims & fail-closed checks (`tenant-context.test.ts`) |
| **Feedback & Security Disclosures** | **WORKING** | `backend/supabase/migrations/0019_feedback_and_security_disclosures.sql`, `backend/src/db/repositories/{feedback,security-report,notifications}.repository.ts`, `backend/src/server/routes/{feedback,security-reports,admin-feedback,admin-security-reports,notifications}.ts`, `frontend/src/features/feedback/*`, `frontend/app/{dashboard,admin}/feedback/page.tsx` | Magic-byte raster validation, idempotent submission, strict role separation (`is_feedback_admin` vs `is_security_reviewer` vs workspace admin), AES-256-GCM encrypted disclosures, internal note isolation, notifications & E2E (`feedback-and-security-disclosures.test.ts`, `diagnostics.test.ts`, `feedback-system.spec.ts`) |
| **Minimal OAuth Identity** | **WORKING** | `backend/src/lib/github/user-auth.ts` | Scoped strictly to `read:user,user:email`; tested in `github-auth-sync.test.ts` |
| **Single-Agent Governance** | **ENFORCED** | `AGENTS.md` | Single primary agent policy documented and enforced |
| **Live GitHub App Ingress** | **GATED** | `backend/src/lib/github/` | Requires production `GITHUB_APP_PRIVATE_KEY` |
| **Live Supabase Auth** | **GATED** | `backend/src/server/middleware/auth.ts` | Requires production `SUPABASE_JWT_PUBLIC_KEY` |

---

## 3. Build & Test Verification Ledger

### 3.1 Static Analysis & Compilation
- **TypeScript Typecheck (`npm run lint`):**
  - Runner: `scripts/local/validate.mjs` — phase-aware, streaming, bounded (per-phase timeout 300s, fail-fast, exit-code propagation; `npm run lint:parallel` opts into bounded concurrency 2)
  - Backend: `tsc --noEmit` -> **0 errors, 0 warnings** (4.1s)
  - Frontend: `tsc --noEmit` -> **0 errors, 0 warnings** (1.9s; `.next/dev/**` added to `tsconfig.json` `exclude` — Next.js 16 re-adds its dev include on every `next dev`/`next build`, but `exclude` wins, so dev sessions no longer poison typecheck)
- **Local Orchestrator Reliability Suite (`npm run test:local` / `npm run test:prod`):**
  - `npm run test:local`: **48/48 assertions passed** — bounded subprocess execution (`runStreaming` timeout → SIGTERM → SIGKILL process tree), live streaming with bounded tail, worker readiness contract (`readyPattern`) resolution/timeout/crash-rollback, stale lock recovery and cleanup, competing-orchestrator prevention. Wired into CI `quality-gate`.
  - `npm run test:prod`: Production-parity lifecycle test starting compiled frontend (`next start`), compiled backend, and compiled worker (`worker-entry.js`) and verifying PostgreSQL, health, worker polling, SIGINT/SIGTERM drain, and orphan-free teardown.

### 3.2 Production Compilation (`npm run build`)
- **Backend Build (`npm run build:backend`):**
  - Compiler: `tsup` (Node 20 ESM + DTS)
  - Output: `dist/index.js`, `dist/cli/hopper.js`, `dist/server/index.js`, `dist/workers/worker-entry.js`
  - Result: **Clean build, 0 errors**
- **Frontend Build (`npm run build:frontend`):**
  - Compiler: Next.js 16.5.0 App Router (`next build`, Turbopack)
  - Output: 25/25 prerendered static & dynamic routes (`.next`)
  - Build Warnings: **0 warnings** (resolved `cache-dir`, `allowScripts` for `esbuild`, and Rollup Zod annotations)
  - Result: **Clean build, 0 errors**

### 3.3 Automated Test Execution
- **Backend Test Suite (`npm test`):**
  - Test runner: Vitest v5.1.2
  - Result: **63 passed (63 test files)**, 0 failed, 0 skipped, 0 unhandled errors (Batch 1 + Batch 2 + Batch 3 + Wave 1 security hardening verified 2026-12-20)
  - Test count: **448 passed (448 tests)**
  - Batch 3 targeted AI suites: 4 files / 49 tests passed (`ai-budget-controller`, `ai-gateway`, `ai-provider-reliability`, `ai-gateway-hardening`)
- **Frontend Test Suite (`npm run test:frontend`):**
  - Test runner: Vitest v5.1.2
  - Result: **14 passed (14 test files)**, 0 failed, 0 skipped (verified 2026-12-20)
  - Test count: **108 passed (108 tests)**
  - Duration: ~1s
- **End-to-End Suite (`npm --prefix frontend run test:e2e`):**
  - Runner: Playwright (desktop 1440×900 + mobile 390×844 projects, production build via `next start`)
  - Result: **186 passed, 6 skipped, 0 failed** (verified 2026-12-20)
  - Scope: public routes, Bento landing spec (`landing-bento.spec.ts`), Auth/Dashboard motion spec (`auth-dashboard-motion.spec.ts`), auth (including legacy-token purge), marketing interactions, app shell, 7-chapter/26-step onboarding tours, multi-viewport dashboard sweep, feedback/admin/notifications, free-product settings/members/failure/telemetry (`full-stack-flows.spec.ts`), route-level populated/empty/error/sign-out coverage (`route-coverage.spec.ts`), URL-backed state & motion (`url-state-and-motion.spec.ts`), Light/Dark/System theme & async sync (`experience-acceptance.spec.ts`), axe WCAG A/AA scans (`a11y.spec.ts`), motion suite, visual baselines
  - Baseline stability: Inter and JetBrains Mono are self-hosted through `next/font/local`, so screenshot metrics no longer depend on host fontconfig. Earlier CI runs failed only because the uninstalled `Inter` fell back to a wider host font.

### 3.4 Production-parity lifecycle execution (December 16, 2026)

Executed the compiled stack, not source or unit mocks: `npm run build` (backend +
frontend OK), `.next/BUILD_ID` present, compiled `dist/server/index.js` and
`dist/workers/worker-entry.js` present. `start-prod.mjs` was run on isolated
ports (`BACKEND_PORT=3100`, `FRONTEND_PORT=5174`) with dummy local-only webhook
secret and private key values; no real credential was used. Verified:
PostgreSQL healthy, compiled API healthy (`GET /api/health` → 200 with
`database.isHealthy: true`, PostgreSQL 16.15 + pgvector), compiled worker ready
(`Local durable queue worker started`, processing jobs), compiled frontend
ready (HTTP 200). Both SIGINT and SIGTERM were sent to the orchestrator; each
run logged graceful frontend/backend/worker shutdown, `[Worker] Local queue
worker stopped` → `Background worker shut down cleanly` (pool closed only after
the in-flight tick drained), all child PIDs dead, ports 3100/5174 free, session
file and orchestrator lock cleared. `findHopperProcesses()` returned `[]` and
`npm run stop` reported no Hopper processes. A first run with an empty webhook
secret correctly fail-fast rolled back on backend crash. See
`docs/design/HOPPER_DESIGN_SYSTEM.md` §12.

> **Final code-review remediation (December 16, 2026):** the landing now has a
> genuine dark theme — its raw paper/ink ladder flips with `data-theme`, and
> intentional paper-on-forest/lime-on-ink usages were remapped to stable
> `--lh-on-panel*` / `--lh-on-lime` tokens. Public pages and the console expose
> the same semantic token names (`--surface-*`, `--text-*`, `--border-*`,
> `--accent`) with each surface's own palette; the shared `ThemeToggle` now
> consumes those names and also exposes **System**, matching Topbar/Settings.
> `raceWithTimeout()` clears its handle on settle, removing the 10 s process
> linger from the supervision tests (`npm run test:local` 48/48, wall 11.5 s).
> Landing visual baselines were regenerated after manual review; 56 production
> screenshots across 13 routes in light/dark at 1440/390 showed zero overflow
> and zero console errors. An independent read-only review found one important
> dark-mode regression — the CTA footer's `.lh-btn-dark:hover` resolved the
> flipped `--lh-paper` to near-black on near-black — now remapped to
> `--lh-lime-2` with a hover contrast assertion. The same pass also fixed the
> dark grasshopper mark's accent/eye highlight, a leaked watchdog timer in
> Test 22, and made dark tokens follow the pre-paint `html[data-theme]` so a
> light surface never first paints with the SSR default dark ladder.
> See `docs/design/HOPPER_DESIGN_SYSTEM.md` §12.

### 3.3 Environment Preflight (`npm run doctor`)
- **15 passed, 4 expected warnings** (webhook secret, AI key, and API/frontend not running). Covers Node.js (v24), npm, Docker, Docker Compose, workspaces, `.env` configs, database connectivity, and retired Cloudflare artifact guards.

### 3.4 Hallmark UI/UX Redesign Verification (`design.md`)
- **Hallmark Skill Reference:** Activated via Antigravity's installed `hallmark` skill (`~/.gemini/config/skills/hallmark/SKILL.md`), verified identical to `Nutlope/hallmark` @ `04977e15f3dfd6ee4b74c887dac3eb52665d6c92`.
- **Static & App Audit (`sloplint.mjs`):**
  - Before: `2 FAIL, 4 WARN` (marketing/auth) and `44 FAIL, 7 REFLEX, 11 WARN` (app components and routes).
  - After: **0 FAIL, 0 REFLEX, 0 WARN** across both marketing/auth (`15` files) and app scope (`35` files).
- **Browser & Responsive Sweep (`1440px`, `1280px`, `768px`, `390px`, `360px`):**
  - Covered routes include `/`, `/login`, `/auth`, `/app/overview`, `/app/investigations`, `/app/investigations/:signatureId`, `/app/activity`, `/app/diagnoses`, `/app/repositories`, `/app/trends`, `/app/integrations`, `/app/settings/general`, `/app/settings/members`, `/app/failures/:failureId` with `0` horizontal overflow and `0` console/page errors.
- **Key Architectural & Craft Improvements:** Locked `design.md`; eliminated tracked-caps eyebrows (`PageHeader`, `Sidebar`, `DataTable`, `InvestigationPage`, `DiagnosesPage`, `TrendsPage`, `IntegrationsPage`, `CommandPalette`, `TourSpotlightOverlay`, `RouteErrorBoundary`); raised all functional text to `>= 11px`; replaced `HealthRing` donut gauge with a typographic tabular Health Score verdict tile; removed decorative glow orbs and translucent blur washes; unified `/auth` (`LoginPage.tsx`) with Hallmark gateway craft; aligned landing pricing limits with `quota-guard.ts`.

---

## 4. Production Release Blockers

The application code is complete and the local gates are green, but the system is **not production-ready**: deployment, live integrations, production Supabase PITR, and alert delivery are unverified. A local disposable restore drill passed (202 ms dump, 531 ms restore, 38 tables, 38 RLS-enabled) and `/api/metrics` now exposes real operational telemetry; these prove the procedure and endpoint, not production recovery. See `docs/audit/ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md` and `docs/operations/OPERATIONAL_RUNBOOK.md` §5–§6.

| Blocker ID | External Service | Required Configuration Keys | Impact if Unconfigured | Resolution |
|---|---|---|---|---|
| **BLOCKER-01** | **Supabase Cloud** | `VITE_SUPABASE_URL`<br>`VITE_SUPABASE_ANON_KEY`<br>`SUPABASE_JWT_SECRET` | External users cannot register via Supabase Auth | Create Supabase project; configure secrets in Vercel |
| **BLOCKER-02** | **GitHub App** | `GITHUB_APP_ID`<br>`GITHUB_APP_CLIENT_ID`<br>`GITHUB_APP_CLIENT_SECRET`<br>`GITHUB_APP_WEBHOOK_SECRET`<br>`GITHUB_APP_PRIVATE_KEY` | External repos cannot install Hopper; cannot receive live webhooks or post PR comments | Register GitHub App in GitHub Developer Settings; generate `.pem` private key |
| **BLOCKER-03** | **Free Product Model** | None (Stripe removed) | — | **RESOLVED** — Hopper is free; migrations `0026`/`0028` removed Stripe/quotas |
| **BLOCKER-04** | **Repository License** | `LICENSE` file present | — | **RESOLVED** — Apache-2.0 text committed |

---

## 5. Security Posture Assessment

- **Authentication:** Browser sessions are HttpOnly `hopper_session` cookies with HMAC-signed serverless OAuth state; programmatic tokens are memory-only. Supabase JWTs remain supported with strict algorithm allowlisting (HS256, RS256, ES256). The retired `hopper_auth_token` localStorage key is purged and never trusted.
- **Tenant Isolation:** API authorization is the primary boundary: every tenant query is scoped and membership-checked. PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`, non-superuser `hopper_app`) is defense-in-depth for Supabase/PostgREST roles and blocks cross-tenant assigned rows when a JWT claim is present. Pooled backend queries do not set that claim, so RLS is not claimed as the API kernel boundary. Migration `0016` revoked `public` grants from `anon`/`authenticated` and enabled RLS on infrastructure tables.
- **Log Data Scrubbing:** Regex-based scrubbing redacts AWS credentials, GitHub tokens, database URIs, and SSH keys before storage or LLM prompting.
- **Prompt Injection Hardening:** Log content is wrapped in `<UNTRUSTED_CI_LOG>` boundaries with strict non-instructional parsing directives.
- **Webhook Authenticity:** Constant-time HMAC comparison prevents timing attacks on GitHub and Stripe webhooks.
- **Legacy Artifact Guard:** Automated CI guards prevent the reintroduction of retired Cloudflare, Redis, or BullMQ configuration files.
