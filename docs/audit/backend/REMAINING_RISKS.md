# Hopper Remaining Risks & Production Gates

**Branch:** `audit/backend-deep-inspection`  
**Date:** 2026-12-22

---

## 1. Release-Blocking Gates (Must Clear Before Production GA)

| ID | Severity | Area | Action Required |
|---|---|---|---|
| **BE-018** | **High** (Partially Mitigated) | Multi-Tenant RLS / Runtime DB Role | Decide runtime role architecture: if production `DATABASE_URL` runs as `hopper_app`, wire `withTenantContext()`/`withWorkspaceContext()` across Express routes and add explicit `organizations` write policies under `FORCE RLS`. Today Express enforces tenant isolation in app code while RLS defends PostgREST/Supabase roles and `0032` covers AI system tables. |
| **SEC-003** | **High** (Operator Gate) | `hopper_app` Runtime Credential | Execute `backend/scripts/rotate-runtime-role.mjs` on Staging and Production Supabase and update Vercel `DATABASE_URL` (`docs/security/CREDENTIAL_ROTATION_RUNBOOK.md`). Application startup guard already blocks the retired `0008` credential in production. |
| **OPS-DR** | **High** (Operator Gate) | Supabase PITR & Backups | Confirm PITR is enabled in Supabase project settings and run one authorized staging point-in-time restore (`docs/operations/DISASTER_RECOVERY.md`). |
| **LIVE-EXT** | **High** (Staging Gate) | Live Integrations | Exercise real GitHub App auth, webhook delivery, sticky PR comment/Check Run API calls, Groq/NVIDIA NIM live calls, and `ALERT_WEBHOOK_URL` delivery on Vercel staging. |
| **ENV-PROD** | **Medium** (Operator Gate) | Vercel Runtime Env | Confirm `DATABASE_URL` (no `DIRECT_URL` on runtime service), `FRONTEND_URL`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET`, `HOPPER_ENCRYPTION_KEY`, `JWT_SECRET`/`SUPABASE_JWT_PUBLIC_KEY`, `CORS_ALLOWED_ORIGINS`, `CRON_SECRET`, `METRICS_TOKEN`, and `AUTO_MIGRATE=false` are set. |

---

## 2. Phase 13 Deployment, Live Vercel & CI Findings (Updated Live 2026-12-22)

| Item | Severity | Location | Live Evidence & Action |
|---|---|---|---|
| **VCR 50-image quota cap** | **High (Deploy Blocker)** | `vcr.vercel.com/johan-droids-projects/hopper/backend` | Recent Vercel builds (`hopper-i2ngucuwe`, `4aqd7lt6n`, `p417k0j5g`, `kxur6miyv`, `7o42cvcge`) succeeded compiling backend (`35.7s`) + Next.js (`5.8s`, `25/25` pages), then failed pushing: `denied: repository has reached the maximum allowed number of images`. Registry holds **50 images** (incl. 1 untagged `<none>` + 10 obsolete `17d–20d` images). Active prod (`hopper-aap6784wu`) uses `14b3b7be8bb2` (`image_zvy5dpP046c3wZz6jdDxtIGJcU1z`). **Action:** Approve deleting those 11 obsolete images via `vercel vcr image delete ... --confirm-name <id>`. |
| **Vercel Deployment Protection on Production** | **High (Webhook / Public Gate)** | `https://hopper-rho.vercel.app` | Unauthenticated `curl` to `/api/health`, `/api/metrics`, and `/api/cron/queue-drain` returns `HTTP 302 Protected by Vercel Authentication`. Authenticated `vercel curl /api/health` returns `200 healthy` (`PostgreSQL 17.11`, `pgvector: true`, `queue: {pending:0, completed:14, dead:0}`), and `vercel curl /api/metrics` returns `401 UNAUTHORIZED`. **Action:** Verify Protection Bypass for Automation / public Production access so GitHub webhooks & cron jobs are not blocked by SSO `302`. |
| **Live `DIRECT_URL` on runtime & `AUTO_MIGRATE` unset** | Medium | Vercel Project Env (`hopper`) | `vercel env ls` confirms `DIRECT_URL` is set in Production/Preview runtime and `AUTO_MIGRATE` is unset (defaults to `true` cold-start boot check). `METRICS_TOKEN` and `ALERT_WEBHOOK_URL`/`DISCORD_WEBHOOK_URL` are unset. |
| **Container non-root user & OCI `HEALTHCHECK` warning** | Low | `backend/Dockerfile` | Runtime stage (`node:20-alpine`) omits `USER node`; Buildah warns `HEALTHCHECK is not supported for OCI image format and will be ignored` (harmless for Vercel; retained for Docker). |
| **`.env.example` drift** | **FIXED** | `backend/.env.example` | Added `FRONTEND_URL` and documented `AUTO_MIGRATE=false` to match `app.ts` and root `.env.example`. |
| **CI branch trigger** | Info | `.github/workflows/ci.yml:7` | `on.push.branches` covers `[main, 'migration/**']`, not `audit/**`. PRs to `main` still run the full CI gate. |
| **CI Node 20 → 22 & test env isolation** | **FIXED** | `.github/workflows/ci.yml:20`, `runtime-config.test.ts`, `backend-deep-audit.test.ts` | PR #24 (`8758c34`) isolated tests from CI `SUPABASE_JWT_SECRET` & `AI_PROVIDER=mock` defaults and bumped `NODE_VERSION: '22'` (fixed Vitest 5 `Map.groupBy` crash). `Typecheck · Tests · Build` turned **GREEN** on `main` (`51127523347`). |
| **Playwright E2E race on `onboarding.spec.ts:362`** | **FIXED** | `frontend/e2e/onboarding.spec.ts:362-367` | Tight loop clicked `Next` 25× without asserting `Step ${i + 1} of 26`, causing 1 desktop flake on `main` (`51127523347`: `189 passed, 1 failed`). Fixed to match lines 324–330. |
| **Cron cadence** | Info | `vercel.json:13-19` | Only `queue-drain` (`*/15 * * * *`) is scheduled; it runs queue draining, pruning, budget reconciliation, and alert dispatch together. Add a separate `*/5` schedule for `/api/cron/alert-dispatch` if faster alerting is needed. |
| **Operational runbook drift** | Low | `docs/operations/OPERATIONAL_RUNBOOK.md` | Still cites `0001`–`0021` and `54 files / 385 tests` instead of `0001`–`0034` and `68 files / 530 tests`. |

---

## 3. Open Deferred / Informational Audit Items (`BE-INFO-*`)

*(Full evidence in [FINDINGS_REGISTER.md](./FINDINGS_REGISTER.md).)*

- **BE-INFO-01 (Medium):** SSRF DNS rebinding TOCTOU between `assertSafeOutboundUrl()` and `fetch()` (needs `undici` pinning; hosts remain allowlisted with `redirect: 'error'`).
- **BE-INFO-02 (Low/Med):** Confirm Supabase Auth locks user mutation of `user_metadata.provider_id`.
- **BE-INFO-03 (Low):** No `schema_migrations` tracking table (all 34 migrations are forward-only & idempotent).
- **BE-INFO-05 (Low):** Static scrypt salt applies only when a non-32-byte passphrase is used for `HOPPER_ENCRYPTION_KEY`.
- **BE-INFO-07 (Info):** `claimWebhookDelivery` ignores `ttlSeconds` (keeps stricter 24h replay window).
- **BE-INFO-08 (Low):** `slack-alert.processor.ts` writes single-occurrence flakiness score pending history schema.
- **BE-INFO-09 (Low):** Admin/reviewer role not verified on ticket assignment target.
- **BE-INFO-10 (Info):** `ageVerified=true` is standard clickwrap self-attestation.
- **BE-INFO-11 (Medium):** `runMigrations()` runs fire-and-forget unless `AUTO_MIGRATE=false`.
- **BE-INFO-12 (Low):** `/api/health` returns `200` on `degraded` (pinned contract).
- **BE-INFO-13 (Low):** `FeedbackRepo`/`SecurityReportRepo` call global `withTransaction()` instead of `this.executor`.
- **BE-INFO-14 (Low):** Narrow concurrent state race in `0029` `hopper_begin_webhook_delivery()` dead-letter `UPDATE`.
- **BE-INFO-15 (Low):** Non-transactional `0002` HNSW index build (verified `indisvalid = true`).
- **BE-INFO-16 (Low):** Asymmetric `ai_cost_reservations_modify` RLS & missing range `CHECK` constraints.
- **BE-INFO-17 (Info):** Global HNSW index post-filtered by `repo_id` (monitor at high skew).
- **BE-INFO-18 (Low):** 15 low-traffic unindexed FKs, 11 non-`FORCE` RLS infra tables, `CHAR(64)` vs `::text` cast, dup `listRecentByRepo`, non-sargable `COALESCE`.
- **BE-INFO-19 (Info):** `cron`/`webhooks` error envelope contract, unbounded member/repo lists, retained internal/legacy auth routes.
- **BE-INFO-20 (Info):** Non-prod `'mock'` token heuristic, harmless rate-limit SQL tautology, same-ID out-of-order reinstall replay, bounded pagination caps.
- **BE-INFO-21 (Info):** Non-fatal Slack warning contract; Vercel Queues unused in favor of `*/15` cron drain.
- **BE-INFO-22 (Info):** Direct `scrubSecrets()` >2 MB head slice, no in-app ZIP decompression, legacy `IngestionEngine` test fallback.
- **BE-INFO-23 (Info):** `flakiness-engine.ts` is an additive `2–99` heuristic (`modelType: 'heuristic'`), not a calibrated Bayesian posterior; update `AGENTS.md` §1 prose accordingly.
- **BE-019 (Doc):** Non-Supabase vanilla PG16 installs must run `scripts/ci/bootstrap-pg-roles.mjs` before `migrate` (fails at `0022` otherwise).
