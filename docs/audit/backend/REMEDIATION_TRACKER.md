# Hopper Backend Remediation Tracker

**Branch:** `audit/backend-deep-inspection`  
**Base Commit:** `f4d3796`  
**Last Updated:** 2026-12-22

| ID | Severity | Subsystem | Status | Fix Summary | Test Evidence |
|---|---|---|---|---|---|
| **BE-001** | Critical | Platform RBAC (`role-guards.ts`) | **FIXED & VERIFIED** | Removed mutable `profile.username` from Feedback Admin & Security Reviewer env allowlists | `backend-deep-audit.test.ts` (`BE-001`) |
| **BE-002** | High | Auth / Sync (`workspace-sync.repository.ts`, `auth.ts`) | **FIXED & VERIFIED** | Scoped token preservation to `user_profile_id = EXCLUDED.user_profile_id`; `409 SYNC_REAUTH_REQUIRED` on cross-user sync | `backend-deep-audit.test.ts` (`BE-002`, live PG) |
| **BE-003** | High | GitHub Sync (`sync-service.ts`, `repository.repository.ts`) | **FIXED & VERIFIED** | Prevented cross-workspace org/repo writes & metadata leaks during user sync; scoped webhook repo removal by `org_id` | `backend-deep-audit.test.ts` (`BE-003`) |
| **BE-004** | High | GitHub Auth (`user-auth.ts`, `auth.ts`) | **FIXED & VERIFIED** | Explicit `emailVerified` from `/user/emails` only; production refuses default OAuth state secret; strict `/^\d+$/` timestamp; fetch timeout | `backend-deep-audit.test.ts` (`BE-004`) |
| **BE-005** | Medium | Auth Middleware (`middleware/auth.ts`) | **FIXED & VERIFIED** | Safe cookie `decodeURIComponent`; `ES256` `ieee-p1363` verification; enforce `expectedIssuer` when `iss` absent | `backend-deep-audit.test.ts` (`BE-005`) |
| **BE-006** | Medium | Durable Queue (`job-store.ts`, `consumer.ts`) | **FIXED & VERIFIED** | Atomic `workerId`-fenced `fail()` & dead-letter insert; fenced `retry()` passed from `drainQueue()` | `backend-deep-audit.test.ts` (`BE-006`, live PG) |
| **BE-007** | Medium | Log Fetcher (`log-fetcher.ts`) | **FIXED & VERIFIED** | Validated `repoFullName`/`commitSha`/`ref` & blocked `..` workflow traversal; removed fake prod fallback filenames | `backend-deep-audit.test.ts` (`BE-007`) |
| **BE-008** | Medium | API Validation (`diagnose.ts`, `signatures.ts`) | **FIXED & VERIFIED** | UUID validation + `scrubSecrets()` on `/api/diagnose/history`; safe `decodeURIComponent` returning `400` on `/api/signatures/:id` | `backend-deep-audit.test.ts` (`BE-008`) |
| **BE-009** | Medium | SSRF Defense (`ssrf-guard.ts`, `api-client.ts`) | **FIXED & VERIFIED** | Blocked NAT64/6to4/IPv4-compatible IPv6 & trailing dots; prod `GitHubApiClient` enforces `https:`, no creds, no loopback | `backend-deep-audit.test.ts` (`BE-009`) |
| **BE-010** | Low/Medium | PR Reporter (`pr-reporter.ts`) | **FIXED & VERIFIED** | `safeDashboardUrl` accepts configured `FRONTEND_URL`/`APP_URL`; scrubbed error logs & check-run annotations | `backend-deep-audit.test.ts` (`BE-010`) |
| **BE-011** | Low | Telemetry / Health / DB (`telemetry.ts`, `consumer.ts`, `coordination.ts`, `client.ts`) | **FIXED & VERIFIED** | Workspace-scoped queue metrics in `/api/telemetry/overview`; sanitized health errors; safe `ROLLBACK` + `client.release(releaseErr)` | `full-stack-integration.test.ts`, `health-api.test.ts`, `queue-job-store-postgres.test.ts` |
| **BE-012** | Medium | Express Ingress (`app.ts`, `error-handler.ts`) | **FIXED & VERIFIED** | Overwrote `req.headers['x-request-id']` with validated correlation ID; validated fallback in error handler | `backend-deep-audit.test.ts` (`BE-012`) |
| **BE-013** | Medium | Runtime Config (`app.ts`) | **FIXED & VERIFIED** | Rejected `DEFAULT_DEV_JWT_SECRET` at production startup | `backend-deep-audit.test.ts` (`BE-013`) |
| **BE-014** | Medium | Server Lifecycle (`server/index.ts`) | **FIXED & VERIFIED** | Added `keepAliveTimeout`/`headersTimeout`/`requestTimeout` and drained `server.close()` before closing DB pool | `npm run build:backend`, typecheck |
| **BE-015** | Low | Serverless Rewrite (`app.ts`) | **FIXED & VERIFIED** | Restricted `/api/index` rewrite to `/^\/api\/index(?:\/|\?|$)/` | `backend-deep-audit.test.ts` (`BE-015`) |
| **BE-016** | Low | CSRF Middleware (`request-hardening.ts`) | **FIXED & VERIFIED** | Required non-empty token after `Bearer ` before bypassing CSRF check | `backend-deep-audit.test.ts` (`BE-016`) |
| **BE-017** | High | DB Function Privileges (`0032`) | **FIXED & VERIFIED** | Revoked `PUBLIC`/`anon`/`authenticated` `EXECUTE` on all custom functions + locked default privileges; re-granted runtime funcs to `hopper_app` | `rls-coverage.test.ts` (`BE-017`), live `anon` check |
| **BE-018** | High | Runtime RLS Mismatch (`0032`, `db/client.ts`) | **PARTIALLY MITIGATED** | Added `TO hopper_app` write policies for system tables `ai_gateway_requests`/`ai_circuit_breakers`; tenant-table `withTenantContext` wiring deferred (RLS kept strict) | `rls-coverage.test.ts` (`BE-018`) |
| **BE-019** | High | Migrator / Fresh PG16 (`migrator.ts`, `0022`) | **FIXED (CODE) / DOC** | Pre-flight `HOPPER_APP_PASSWORD` length check + fail-closed `PASSWORD NULL` on live-pool migration failure; non-Supabase PG16 requires `bootstrap-pg-roles.mjs` | `backend-deep-audit.test.ts` (`BE-019`), ephemeral drill |
| **BE-020** | Medium | Attachment Cap Race (`feedback`/`security-report` repos) | **FIXED & VERIFIED** | Added `FOR UPDATE` row lock on parent submission/report before attachment count check | `backend-deep-audit.test.ts` (`BE-020/022`) |
| **BE-021** | Medium | DB Indexes (`0032`) | **FIXED & VERIFIED** | Added 7 hot FK/lookup indexes (`workspace_members(user_id)`, `workspaces(owner_id)`, `failure_signatures(signature_hash)`, etc.); dropped 2 duplicate indexes | `migrations.test.ts`, live `EXPLAIN` |
| **BE-022** | Low | Vector Validation (`failure-signature.repository.ts`) | **FIXED & VERIFIED** | Rejected non-finite (`NaN`/`Infinity`) embeddings before `::vector` cast | `backend-deep-audit.test.ts` (`BE-020/022`) |
| **BE-023** | High | Tenant RLS (`0033`) | **FIXED & VERIFIED** | Blocked cross-tenant `NULL`-workspace repo inserts & `user_profiles` privilege self-escalation under `hopper_app` | `rls-coverage.test.ts` (`BE-023`) |
| **BE-024** | High | Membership RBAC (`workspace.repository.ts`, `workspaces.ts`) | **FIXED & VERIFIED** | Atomic advisory-locked `addMemberGuarded` + `actorIsOwner` checks in `update/removeMemberGuarded` | `backend-deep-audit.test.ts` (`BE-024`) |
| **BE-025** | Medium | Repo/Org Linking (`repository/org` repos, `repositories.ts`) | **FIXED & VERIFIED** | Added `expectedWorkspaceId` CAS guard, `req.body ?? {}`, and leaf `workspace_id` propagation | `backend-deep-audit.test.ts` (`BE-025`) |
| **BE-026** | Medium | Background Worker Auth (`github-sync.processor.ts`) | **FIXED & VERIFIED** | Re-verifies current workspace membership (non-viewer) at worker execution time | `backend-deep-audit.test.ts` (`BE-026`) |
| **BE-027** | Medium | Cross-Tenant Join (`telemetry.ts`) | **FIXED & VERIFIED** | Scoped queue/dead-letter joins by `org_login` in addition to `repo_full_name` | `backend-deep-audit.test.ts` (`BE-027/028`) |
| **BE-028** | Low | Guard Hardening (`rbac.ts`, `workspaces.ts`, `failures.ts`) | **FIXED & VERIFIED** | Added `UUID_REGEX` in `rbac.ts`, null profile guards, `'member'` read role, `signature.repo_id` check | `backend-deep-audit.test.ts` (`BE-027/028`) |
| **BE-029** | Medium | Auth Logout (`auth.ts`) | **FIXED & VERIFIED** | Added `enforceAuthRateLimit('logout', 30)` + JWT 3-segment/length guard before revocation insert | `backend-deep-audit.test.ts` (`BE-029..032`) |
| **BE-030** | Medium | Request Body Guards (`diagnose.ts`, `auth.ts`) | **FIXED & VERIFIED** | Guarded `req.body` destructuring against `undefined`/non-object (`400` instead of `500`) | `backend-deep-audit.test.ts` (`BE-029..032`) |
| **BE-031** | Low | Cron / Webhooks (`cron.ts`, `webhooks.ts`) | **FIXED & VERIFIED** | Scrubbed error messages in cron/webhook JSON & logs; reused prod `installedOrg` lookup | `backend-deep-audit.test.ts` (`BE-029..032`) |
| **BE-032** | Low | Query Narrowing (`auth.ts`, `diagnose.ts`) | **FIXED & VERIFIED** | Narrowed `code`, `state`, and `workspaceId` query params with `typeof === 'string'` | `backend-deep-audit.test.ts` (`BE-029..032`) |
| **BE-INFO-19** | Info | Envelope / Pagination / Retained Routes | **DEFERRED** | `cron`/`webhooks` error envelope contract, unbounded lists, retained `supabase/sync` & internal `github/token` | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-13** | Low | Repo Tx Executor | **DEFERRED** | `FeedbackRepo`/`SecurityReportRepo` use global `withTransaction()` instead of `this.executor` | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-14** | Low | `0029` Webhook `dead_lettered` WHERE | **DEFERRED** | Narrow concurrent state race in `hopper_begin_webhook_delivery` | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-15** | Low | `0002` HNSW Non-Tx Build | **DEFERRED** | `indisvalid = true` verified live and post-restart | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-16** | Low | `0001`/`0012` Constraints & RLS Symmetry | **DEFERRED** | Asymmetric `ai_cost_reservations_modify` & missing range `CHECK` bounds | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-17** | Info | `pgvector` HNSW Pre-Filtering | **DEFERRED** | Global HNSW index with `WHERE repo_id = $1` post-filter | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-18** | Low | Remaining FKs, `FORCE RLS`, `bpchar`, Repo Cleanup | **DEFERRED** | 15 low-traffic FKs, 11 non-forced RLS tables, `CHAR(64)` vs `::text` cast, dup repo method, non-sargable `COALESCE` | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-11** | Medium | Server Boot (`server/index.ts`) | **DEFERRED** | Fire-and-forget `runMigrations()` kept non-blocking for local dev; prod should run `AUTO_MIGRATE=false` | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-12** | Low | Health Check (`app.ts`) | **DEFERRED** | HTTP `200` on `degraded` is an explicit contract (`health-api.test.ts:60`) | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-01** | Medium | SSRF DNS pinning | **DEFERRED** | Requires custom `undici` dispatcher (no new deps per audit rule #7); host allowlists & `redirect: 'error'` mitigate risk | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-02** | Low/Medium | Supabase `user_metadata.provider_id` | **DEFERRED** | Standard Supabase JWT field; verify Supabase Auth locks user mutation of `provider_id` | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-03** | Low | Migrator tracking table | **DEFERRED** | All 31 forward-only SQL migrations are idempotent and CI-verified | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-04** | Low | `streamLogWithHeadTailBuffer` CPU loop | **DEFERRED** | Memory is already O(1)-bounded; optimization only | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-05** | Low | Scrypt static salt for passphrases | **DEFERRED** | Unaffected when 32-byte hex/base64 `HOPPER_ENCRYPTION_KEY` is used | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-06** | Low | `GITHUB_APP_ID` prod validation | **DEFERRED** | Follow-up startup validation enhancement | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-07** | Info | `claimWebhookDelivery` ignores `ttlSeconds` | **DEFERRED** | Stricter replay window (24h until prune) | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-08** | Low | Slack processor flakiness score overwrite | **DEFERRED** | Awaiting timestamped pass/fail history schema (`0032_*`) | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-09** | Low | Admin/reviewer role check on assignment | **DEFERRED** | Low risk; target still verified to exist | Documented in `FINDINGS_REGISTER.md` |
| **BE-INFO-10** | Info | `ageVerified` query param self-attestation | **DEFERRED** | Standard clickwrap attestation | Documented in `FINDINGS_REGISTER.md` |
