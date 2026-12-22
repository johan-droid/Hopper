# Hopper Backend Findings Register

**Branch:** `audit/backend-deep-inspection`  
**Base Commit:** `f4d3796`  
**Date:** 2026-12-22

All findings are derived from direct source inspection with exact file and line citations.

---

## Confirmed Defects (Remediated)

### BE-001 — Critical: Privilege Escalation via Mutable `username` in Platform Role Allowlists
- **Files & Lines:** `backend/src/lib/feedback/role-guards.ts:28-33,39-44`, `backend/src/server/routes/users.ts:54-75`
- **Evidence:** `hasFeedbackAdminAccess` and `hasSecurityReviewerAccess` matched `profile.username` against `HOPPER_FEEDBACK_ADMIN_USER_IDS` / `HOPPER_SECURITY_REVIEWER_USER_IDS`. Simultaneously, `PUT /api/user/profile` allows any authenticated user to update their own `username` arbitrarily.
- **Reproduction:** Set `HOPPER_SECURITY_REVIEWER_USER_IDS=sec-lead`; as an unprivileged user call `PUT /api/user/profile` with `{ "username": "sec-lead" }`, then call `GET /api/admin/security-reports`.
- **Root Cause:** Mutable display handle included in privileged identity allowlist.
- **Remediation:** Removed `profile.username` from both env allowlist checks; only immutable IDs (`profile.id`, `profile.user_id`, `userSub`) are checked.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-001`).

### BE-002 — High: Cross-User Staged GitHub Token Takeover on Workspace Sync
- **Files & Lines:** `backend/src/db/repositories/workspace-sync.repository.ts:95-102`, `backend/src/server/routes/auth.ts:810-847`
- **Evidence:** `enqueueSyncState()` unconditionally set `user_profile_id = EXCLUDED.user_profile_id` while preserving the previous owner's `encrypted_github_token` whenever `preserveExistingToken` was true. `POST /api/auth/sync` allowed any non-viewer member to pass `preserveExistingToken: true`.
- **Reproduction:** Owner A signs in via GitHub OAuth (staging A's token on workspace W). Invited member B calls `POST /api/auth/sync { "workspaceId": W }`; `workspace_sync_states` re-assigns A's encrypted token to B, passing the worker ownership check.
- **Root Cause:** Token preservation lacked `user_profile_id` ownership predicate in SQL and route handler.
- **Remediation:** Added `AND workspace_sync_states.user_profile_id = EXCLUDED.user_profile_id` in `enqueueSyncState()`, and rejected cross-user sync requests in `POST /api/auth/sync` with `409 SYNC_REAUTH_REQUIRED`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-002`, live PostgreSQL).

### BE-003 — High: Cross-Tenant Org/Repo Mutation & Metadata Leak During GitHub Sync
- **Files & Lines:** `backend/src/lib/github/sync-service.ts:243-306,484`, `backend/src/db/repositories/repository.repository.ts:110-122`
- **Evidence:** When User B synced a GitHub org already owned by Workspace A, `orgRepo.upsert()` preserved `workspace_id = Workspace A`, and `sync-service.ts` then inserted repos under Workspace A and returned Workspace A's `org.id`/`repo.id` in User B's sync result. `handleRepositoriesRemoved` called `deactivateByGithubRepoId(repo.id)` without scoping to `org.id`.
- **Root Cause:** Missing workspace ownership guard before syncing orgs/repos discovered via a user token; missing `org_id` predicate on webhook removal.
- **Remediation:** Checked `existingOrg.workspace_id` and `existingRepo.workspace_id` against `activeWorkspaceId` (plus post-upsert verification) and skipped foreign-owned orgs/repos; scoped `deactivateByGithubRepoId(githubRepoId, orgId)`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-003`).

### BE-004 — High: Unverified GitHub Email Promoted to `emailVerified: true` & Production OAuth State Fallback
- **Files & Lines:** `backend/src/lib/github/user-auth.ts:128-140,187-221,246-299`, `backend/src/server/routes/auth.ts:247,356,473`
- **Evidence:** `fetchGitHubUser` fell back from verified primary email to `emails[0]` (possibly unverified), and `auth.ts` persisted `emailVerified: Boolean(ghUser.email)`. `generateSignedOAuthState` / `parseSignedOAuthState` silently fell back to `DEFAULT_DEV_JWT_SECRET` in production; `parseInt` accepted trailing garbage in timestamps; `exchangeCodeForToken` lacked a request timeout.
- **Root Cause:** Implicit email-presence verification and missing production secret guard in OAuth state helpers.
- **Remediation:** Added explicit `emailVerified?: boolean` on `GitHubUserProfile` set only when GitHub returns `verified: true` from `/user/emails`; enforced non-default secret in production via `resolveOAuthStateSecret`; enforced `/^\d+$/` timestamp validation; added `AbortSignal.timeout(15_000)` to `exchangeCodeForToken`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-004`).

### BE-005 — Medium: Malformed Cookie `URIError`, RFC 7515 `ES256` Verification & Optional `iss` Check
- **Files & Lines:** `backend/src/server/middleware/auth.ts:123-126,169-172,210-215`
- **Evidence:** `decodeURIComponent(match[1])` was unguarded (500 `URIError`); `ES256` verification omitted `dsaEncoding: 'ieee-p1363'`; explicit `options.expectedIssuer` skipped validation if `payload.iss` was absent.
- **Remediation:** Wrapped `decodeURIComponent` in `try/catch`, enabled `ieee-p1363` for `ES256`, and required `payload.iss === options.expectedIssuer` when `expectedIssuer` is supplied.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-005`).

### BE-006 — Medium: Queue Lease Fencing TOCTOU Race in `PostgresJobStore.fail()` & Unfenced `retry()`
- **Files & Lines:** `backend/src/queue/job-store.ts:201-305,454-465`, `backend/src/queue/consumer.ts:154-160`
- **Evidence:** `fail()` ran an unlocked `SELECT`, checked `locked_by`, then executed `UPDATE ... WHERE id = $1` without the `locked_by` predicate. `retry()` lacked `workerId` fencing and `drainQueue()` did not pass `options.workerId`.
- **Remediation:** Converted `fail()` to a single fenced `UPDATE ... WHERE id = $1 AND status = 'processing' AND locked_by = $5 RETURNING ...` and inserted dead-letter rows strictly when that update transitioned to `'dead'`. Added optional `workerId` fencing to `retry()` and passed it from `drainQueue()`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-006`, live PostgreSQL).

### BE-007 — Medium: GitHub API Path-Traversal Risk & Fabricated Production Fallback Filenames
- **Files & Lines:** `backend/src/lib/github/log-fetcher.ts:169,273,318-347,365-395`
- **Evidence:** `repoFullName`, `commitSha`, and `workflowPathOrName` were interpolated into GitHub REST URLs without traversal checks (`../`). On failure, `fetchCommitModifiedFiles` returned hardcoded fake filenames `['src/auth/jwt-verifier.ts', 'src/auth/jwt-verifier.spec.ts']` even in production.
- **Remediation:** Added `assertValidRepoFullName`, `assertValidGitRef`, URL segment encoding, and `..`/`\0` rejection in `fetchWorkflowDefinition`. Returned `[]` on failure in `fetchCommitModifiedFiles`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-007`).

### BE-008 — Medium: Unvalidated Input Causing 500s & Missing Defense-in-Depth Scrubbing
- **Files & Lines:** `backend/src/server/routes/diagnose.ts:31-39,66-70`, `backend/src/server/routes/signatures.ts:31-37`
- **Evidence:** `GET /api/diagnose/history?workspaceId=not-a-uuid` bypassed UUID validation (Postgres `22P02` → 500) and omitted `scrubSecrets()` on returned text fields. `GET /api/signatures/:id` ran `decodeURIComponent` outside `try/catch` (500 `URIError`).
- **Remediation:** Enforced `UUID_REGEX` check and `scrubSecrets()` on diagnose history; wrapped `decodeURIComponent` in `try/catch` returning `400`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-008`).

### BE-009 — Medium: SSRF IPv6 Transition Ranges, Trailing Dot & Production Loopback Host
- **Files & Lines:** `backend/src/lib/security/ssrf-guard.ts:88-96,126`, `backend/src/lib/github/api-client.ts:340-362`
- **Evidence:** `isPrivateOrReservedIp` did not block `64:ff9b::/96` (NAT64), `2002::/16` (6to4), or deprecated `::a.b.c.d`. Trailing dots (`localhost.`) bypassed `BLOCKED_HOSTNAMES`. `GitHubApiClient.validateTargetHost` allowed `http://`, embedded credentials, and loopback hosts unconditionally in production.
- **Remediation:** Blocked all three IPv6 transition ranges and stripped trailing dots in `ssrf-guard.ts`. In `validateTargetHost`, blocked embedded credentials, required `https:` in production, and restricted loopback hosts to non-production.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-009`).

### BE-010 — Low/Medium: Hardcoded `hopper.dev` PR Report Link & Unscrubbed Error/Annotation Text
- **Files & Lines:** `backend/src/lib/github/pr-reporter.ts:158-183,310-325,405`
- **Evidence:** `safeDashboardUrl` only accepted `hopper.dev`, breaking links on real Vercel deployments (`FRONTEND_URL`/`APP_URL`). `recordPublicationAttempt` errors, `console.warn`, and Check Run annotation messages omitted `scrubSecrets()`.
- **Remediation:** Added configured `FRONTEND_URL`/`APP_URL` hostnames to `safeDashboardUrl` allowlist (https-only in prod) and applied `scrubSecrets()` to error logs/records and annotations.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-010`).

### BE-011 — Low: Cross-Tenant Queue Counts in `/api/telemetry/overview`, Raw Health Errors & Transaction Rollback Safety
- **Files & Lines:** `backend/src/server/routes/telemetry.ts:47-85`, `backend/src/queue/consumer.ts:266`, `backend/src/queue/coordination.ts:304`, `backend/src/db/client.ts:262-385`
- **Evidence:** `/api/telemetry/overview` returned global `store.metrics()` and `store.deadLetterCount()` across all tenants; `/api/health` returned raw `err.message` from queue/coordination checks; `withTransaction` / `withTenantContext` / `withWorkspaceContext` did not guard `ROLLBACK` errors (could mask original error and fail to discard dead socket).
- **Remediation:** Scoped `/api/telemetry/overview` queue and dead-letter counts to repositories belonging to the requested workspace; replaced raw health errors with static safe messages; guarded `ROLLBACK` in `try/catch` and passed any rollback error to `client.release(releaseErr)` inside `finally`.
- **Regression Test:** Covered by `full-stack-integration.test.ts`, `health-api.test.ts`, `queue-job-store-postgres.test.ts`, and full backend suite.

### BE-012 — Medium (Phase 02): Spoofed `x-request-id` Header Preserved for Downstream Audit & Telemetry Writes
- **Files & Lines:** `backend/src/server/app.ts:228-235`, `backend/src/server/middleware/error-handler.ts:85`
- **Evidence:** `app.ts` validated `req.headers['x-request-id']` against `/^[A-Za-z0-9._:-]{1,128}$/` and wrote the sanitized ID to `res.setHeader('x-request-id', requestId)`, but left the raw caller header on `req.headers['x-request-id']`, which 16 downstream audit/telemetry sites read verbatim.
- **Remediation:** Normalized `req.headers['x-request-id'] = requestId` directly inside the ingress middleware and applied the same regex check to the `error-handler.ts` fallback.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-012`).

### BE-013 — Medium (Phase 02): `DEFAULT_DEV_JWT_SECRET` Not Rejected at Production Startup
- **Files & Lines:** `backend/src/server/app.ts:109-121`
- **Evidence:** `validateRuntimeConfig()` checked for presence of `JWT_SECRET` / `SUPABASE_JWT_SECRET` / `SUPABASE_JWT_PUBLIC_KEY` in production, but allowed the committed `DEFAULT_DEV_JWT_SECRET` literal to boot.
- **Remediation:** Refused `DEFAULT_DEV_JWT_SECRET` at boot in production when `SUPABASE_JWT_PUBLIC_KEY` is absent.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-013`).

### BE-014 — Medium (Phase 02): Missing HTTP Server Timeouts & Un-Drained Graceful Shutdown
- **Files & Lines:** `backend/src/server/index.ts:37-65`
- **Evidence:** `app.listen()` used Node's default 5s `keepAliveTimeout` and no explicit `requestTimeout`; `SIGINT`/`SIGTERM` invoked `closeDatabasePool()` immediately without awaiting `server.close()`.
- **Remediation:** Configured `keepAliveTimeout = 61_000`, `headersTimeout = 65_000`, `requestTimeout = 120_000`, guarded duplicate signals, awaited `server.close()` (calling `closeIdleConnections()` and bounding drain with a 10s unref'd timer), then closed the DB pool.

### BE-015 — Low (Phase 02): Overbroad Serverless `/api/index` Prefix Rewrite
- **Files & Lines:** `backend/src/server/app.ts:205-215`
- **Evidence:** `req.url.startsWith('/api/index')` rewrote unrelated prefixes like `/api/index-health` into `/api-health`.
- **Remediation:** Restricted rewrite to `/^\/api\/index(?:\/|\?|$)/`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-015`).

### BE-016 — Low (Phase 02): Whitespace-Only `Bearer ` Header Skipped CSRF Origin Check
- **Files & Lines:** `backend/src/server/middleware/request-hardening.ts:130-135`
- **Evidence:** `authHeader.startsWith('Bearer ')` skipped CSRF validation even for empty/whitespace-only Bearer values (`auth.ts` still rejected with 401, so non-exploitable).
- **Remediation:** Added `&& authHeader.slice(7).trim().length > 0`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-016`).

### BE-017 — High (Phase 03): `PUBLIC:EXECUTE` Retained on 24/26 Custom Functions (Incl. `SECURITY DEFINER` Destructive Pruner & Membership Lookups)
- **Files & Lines:** `backend/supabase/migrations/0016_*.sql`, `0017_*.sql`, `0027_*.sql`, `0029_*.sql`
- **Evidence:** Live check inside `hopper-postgres` proved `SET ROLE anon; SELECT public.get_user_workspace_ids('00000000-0000-0000-0000-000000000000'::uuid); SELECT * FROM public.hopper_prune_operational_records(99999);` both **succeeded**. Only `hopper_prune_extended_records` (`0021`) and `hopper_set_runtime_role_password` (`0022`) had revoked `PUBLIC`.
- **Root Cause:** `0016`/`0017` revoked from `anon`/`authenticated` instead of `PUBLIC`, never revoked default function privileges from `PUBLIC`, and `0027`/`0029` ran `DROP FUNCTION` + `CREATE FUNCTION` after `0016` (resetting ACLs to `PUBLIC`).
- **Remediation:** Forward-only migration `backend/supabase/migrations/0032_database_hardening_and_indexes.sql` revokes `ALL` from `PUBLIC`, `anon`, and `authenticated` on every Hopper custom function in `public`, sets `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`, and re-grants `EXECUTE` to `hopper_app` on all functions except owner-only `hopper_set_runtime_role_password`.
- **Regression Test:** `backend/tests/rls-coverage.test.ts` (`grants no custom function EXECUTE privilege to PUBLIC, anon, or authenticated (BE-017)`).

### BE-018 — High (Phase 03): Runtime `hopper_app` Role Blocked by RLS on AI Telemetry & Tenant Tables (`withTenantContext` Unused)
- **Files & Lines:** `backend/supabase/migrations/0014_*.sql`, `0005–0008_*.sql`, `0015_*.sql`, `backend/src/db/client.ts:296-370`
- **Evidence:** Live `SET LOCAL ROLE hopper_app` (no `request.jwt.claim.sub`) showed `INSERT` **BLOCKED by RLS** on `ai_circuit_breakers`, `ai_gateway_requests`, `organizations`, `user_onboarding_states`, `workspaces`, `user_profiles`, and `workspace_members`. `git grep` confirmed `withTenantContext` and `withWorkspaceContext` have **zero callers** in `backend/src/`. Local `backend/.env` connects as superuser `postgres`, masking the mismatch.
- **Root Cause:** System tables `ai_gateway_requests`/`ai_circuit_breakers` (`0014`) shipped with `SELECT`-only policies, and `organizations` (`0005`/`0008`) has `SELECT`-only with `FORCE RLS`. Tenant tables intentionally require `auth.uid()` (`security-tenant-isolation.test.ts`, `onboarding-api.test.ts`), which Express never sets.
- **Remediation (Partial):** Added `FOR ALL TO hopper_app USING (true) WITH CHECK (true)` in `0032` **only** for the two non-tenant AI gateway system tables (`ai_gateway_requests`, `ai_circuit_breakers`). **Did NOT weaken tenant-table RLS** (`workspaces`, `user_profiles`, `workspace_members`, `user_onboarding_states`, `organizations`); wiring `withTenantContext`/`withWorkspaceContext` across Express (plus explicit `organizations` write policy) remains a required production-readiness task if `DATABASE_URL` runs as `hopper_app`.
- **Regression Test:** `backend/tests/rls-coverage.test.ts` (`allows hopper_app runtime role to persist AI gateway telemetry and circuit state (BE-018)`).

### BE-019 — High (Phase 03): Vanilla PG16 Migration Fails at `0022` & `0008`→`0022` Default Password Window
- **Files & Lines:** `backend/supabase/migrations/0022_runtime_role_credential_hardening.sql:46-47`, `0008_*.sql:15-19`, `backend/src/db/migrator.ts:61-104`
- **Evidence:** On a fresh ephemeral `pgvector/pgvector:pg16` container without Supabase roles pre-created, `runMigrations()` failed at `0022` (`error: role "anon" does not exist`) after `0008` had already committed in its own transaction. Also, because `migrator.ts` lacks a `schema_migrations` ledger, every migrate pass re-runs `0008` (setting the committed default literal password on `hopper_app`) until `0022` clears it, and `HOPPER_APP_PASSWORD` length was validated only *after* all migrations committed. (Note: CI passes only because `.github/workflows/database-migrations.yml` runs `scripts/ci/bootstrap-pg-roles.mjs` first; Docker image `pg_hba.conf` uses `trust` for `127.0.0.1` inside the container, so login rejection must be validated over `scram-sha-256`.)
- **Remediation:** Validated `HOPPER_APP_PASSWORD.length >= 16` **before** executing any SQL in `migrator.ts`, and added a fail-closed `finally` guard on live-pool failures that clears `ALTER ROLE hopper_app PASSWORD NULL`. Historical `0022` was left untouched; non-Supabase PG16 installs must run `scripts/ci/bootstrap-pg-roles.mjs` first.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-019`).

### BE-020 — Medium (Phase 03): Concurrent Attachment Cap Race in `addAttachment`
- **Files & Lines:** `backend/src/db/repositories/feedback.repository.ts:390-406`, `backend/src/db/repositories/security-report.repository.ts:412-428`
- **Evidence:** Both `addAttachment()` methods read the parent submission/report without `FOR UPDATE` before checking `COUNT(*) >= 5`, allowing concurrent uploads to exceed the 5-attachment cap.
- **Remediation:** Added `FOR UPDATE` on the parent row `SELECT` inside the transaction in both repositories.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-020/022`).

### BE-021 — Medium (Phase 03): Missing Hot FK/Lookup Indexes & 2 Redundant Duplicate Indexes
- **Files & Lines:** `backend/supabase/migrations/0001_initial_schema.sql:73`, `0004_workspace_tables.sql:66`, `0021_extended_operational_retention.sql:9`, `0032_database_hardening_and_indexes.sql`
- **Evidence:** Live `pg_constraint` / `pg_index` audit found **22 unindexed foreign keys** (notably `workspace_members(user_id)` used in **every** RLS check and `workspaces(owner_id)`), no index leading with `failure_signatures(signature_hash)` (`EXPLAIN` confirmed `Seq Scan`), and **2 duplicate indexes**: `idx_signatures_repo_hash` (exact duplicate of `UNIQUE(repo_id, signature_hash)`) and `idx_hopper_job_dead_letters_created_at` (redundant with `idx_hopper_job_dead_letters_created (created_at DESC)`).
- **Remediation:** `0032` adds 7 hot indexes (`workspace_members(user_id)`, `workspaces(owner_id)`, `failure_signatures(signature_hash)`, `user_profiles(current_workspace_id)`, `workspace_sync_states(user_profile_id)`, `feedback_submissions(workspace_id)`, `user_onboarding_states(workspace_id)`) and drops both duplicates. Post-apply `EXPLAIN` verified `Index Scan using idx_workspace_members_user_id` and `Index Scan using idx_failure_signatures_signature_hash` for untyped (`node-pg`) parameters (explicit `::text` casts still coerce `bpchar::text` — see `BE-INFO-18`).
- **Regression Test:** `backend/tests/migrations.test.ts` + live `EXPLAIN` verification in `hopper-postgres`.

### BE-022 — Low (Phase 03): Non-Finite Embeddings (`NaN`/`Infinity`) Passed to `::vector` Cast
- **Files & Lines:** `backend/src/db/repositories/failure-signature.repository.ts:65-69,207-210`
- **Evidence:** `upsert()` and `findSimilarByEmbedding()` serialized raw JS floats via `[${embedding.join(',')}]` without checking `Number.isFinite(v)`, risking raw PostgreSQL cast failures.
- **Remediation:** Added `embedding.length > 0 && embedding.every((v) => Number.isFinite(v))` guards in both methods (drops invalid vector on `upsert`, returns `[]` on `findSimilarByEmbedding`).
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-020/022`).

### BE-023 — High (Phase 05): Cross-Tenant `NULL`-Workspace Repository Insert Bypass & `user_profiles` Privilege Self-Escalation Under RLS
- **Files & Lines:** `backend/supabase/migrations/0008_*.sql:55-72`, `0006_*.sql:160-164`, `0033_tenant_rls_hardening.sql`
- **Evidence:** Live 2-tenant probe under restricted `hopper_app` role (`request.jwt.claim.sub = Tenant A`) proved:
  1. `INSERT INTO repositories (org_id, workspace_id, ...) VALUES (org_B, NULL, ...)` **SUCCEEDED** because `inherit_repository_workspace_id()` cannot read `org_B` under RLS (returning `NULL`), and `repositories_insert_policy` allowed `workspace_id IS NULL`.
  2. `UPDATE user_profiles SET role = 'owner', is_feedback_admin = true, is_security_reviewer = true WHERE id = self` **SUCCEEDED** (1 row) under RLS (Express `PUT /api/user/profile` blocks these via Zod, so API was protected, kernel was not).
- **Remediation:** Forward-only migration `0033_tenant_rls_hardening.sql` tightens `repositories_insert_policy` and `repositories_update_policy` so `workspace_id IS NULL` requires membership/admin rights on the parent `organizations.workspace_id`, and adds `BEFORE UPDATE` trigger `trg_protect_user_profile_privileges` blocking edits to `role`, `is_feedback_admin`, and `is_security_reviewer` whenever `request.jwt.claim.sub` is non-empty (preserving `BE-017` by revoking `PUBLIC`/`anon`/`authenticated` `EXECUTE`).
- **Regression Test:** `backend/tests/rls-coverage.test.ts` (`BE-023`, live 2-tenant probe as `hopper_app`).

### BE-024 — High (Phase 05): Membership TOCTOU Privilege Escalation / Owner Demotion Race
- **Files & Lines:** `backend/src/db/repositories/workspace.repository.ts:156-296`, `backend/src/server/routes/workspaces.ts:262-386`
- **Evidence:** `POST /api/workspaces/:id/members`, `PATCH /:id/members/:userId`, and `DELETE /:id/members/:userId` checked `actorRole` and `targetRole` via unlocked `getUserRoleInWorkspace()` calls before calling `addMember()` / `updateMemberRoleGuarded()` / `removeMemberGuarded()`. An `admin` racing against a concurrent `owner` promotion could overwrite/demote/remove the newly promoted owner and bypass `LastOwnerConflictError` via `addMember()`'s `ON CONFLICT DO UPDATE`.
- **Remediation:** Added `OwnerPrivilegeRequiredError`, `addMemberGuarded()`, and `{ actorIsOwner }` checks inside the `pg_advisory_xact_lock` transaction of `updateMemberRoleGuarded()` and `removeMemberGuarded()`, and routed all three workspace member mutation routes through them.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-024`).

### BE-025 — Medium (Phase 05): Repository Link-Workspace Race, Missing `req.body` Guard & Leaf `workspace_id` Drift
- **Files & Lines:** `backend/src/db/repositories/repository.repository.ts:91-100`, `organization.repository.ts:60-64`, `backend/src/server/routes/repositories.ts:106,146`
- **Evidence:** `repoRepo.linkWorkspace()` lacked an `expectedWorkspaceId` CAS predicate (allowing concurrent transfer overwrite across tenants); `req.body` was destructured unguarded (`500` on missing body); neither `repoRepo.linkWorkspace()` nor `orgRepo.linkWorkspace()` propagated `workspace_id` to existing `failure_signatures`, `workflow_failures`, or `diagnostic_reports` rows (`0011` triggers are `BEFORE INSERT` only).
- **Remediation:** Added optional `expectedWorkspaceId` CAS predicate (returning `409` on concurrent change), `req.body ?? {}`, and denormalized leaf `workspace_id` propagation in both `linkWorkspace()` methods.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-025`).

### BE-026 — Medium (Phase 05): Stale Background Worker Authorization in `processGitHubSyncJob`
- **Files & Lines:** `backend/src/workers/processors/github-sync.processor.ts:110-135`
- **Evidence:** `processGitHubSyncJob()` verified `staged.userProfileId === payload.userProfileId`, but did NOT re-verify current membership in `payload.workspaceId`. A user removed or demoted to `viewer` after enqueue could still execute the queued sync job and mutate the workspace.
- **Remediation:** Re-checks `workspaceRepo.getUserRoleInWorkspace(payload.workspaceId, payload.userProfileId)` before invoking `syncUserGitHubResources()`; fails closed (`reauth_required`, clears staged token) if `null` or `'viewer'`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-026`).

### BE-027 — Medium (Phase 05): Cross-Tenant Queue/Dead-Letter Join Leak in `/api/telemetry/overview`
- **Files & Lines:** `backend/src/server/routes/telemetry.ts:56-72`
- **Evidence:** Queue and dead-letter counts joined `hopper_job_queue` / `hopper_job_dead_letters` solely on `LOWER(r.full_name) = LOWER(q.repo_full_name)` (`repositories.full_name` is not unique), allowing a colliding repo name in another tenant to leak queue counts.
- **Remediation:** Added `AND (o.github_account_login IS NULL OR q.org_login IS NULL OR LOWER(o.github_account_login) = LOWER(q.org_login))` (and `d.org_login`) to both queries.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-027/028`).

### BE-028 — Low (Phase 05): Minor Guard Gaps (`rbac.ts` UUID, `workspaces.ts` Null Guards/`'member'` Role, `failures.ts` Signature Repo Check)
- **Files & Lines:** `backend/src/server/middleware/rbac.ts:25`, `backend/src/server/routes/workspaces.ts:236,418,503`, `backend/src/server/routes/failures.ts:55`
- **Evidence:** `requireWorkspaceRole` lacked `UUID_REGEX` validation; `workspaces.ts` lines `418`/`503` used `req.userProfileId!` without a null check; `GET /:id/members` omitted DB-allowed `'member'` role; `failures.ts` did not assert `signature.repo_id === failure.repo_id`.
- **Remediation:** Fixed all four guards cleanly.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-027/028`).

### BE-029 — Medium (Phase 06): Unrate-Limited `POST /api/auth/logout` Accepted Arbitrary Non-JWT Strings
- **Files & Lines:** `backend/src/server/routes/auth.ts:410-443`
- **Evidence:** `POST /api/auth/logout` omitted `enforceAuthRateLimit()` and persisted SHA-256 hashes of arbitrary malformed `Authorization: Bearer <garbage>` strings into `hopper_revoked_tokens`.
- **Remediation:** Added `enforceAuthRateLimit(req, 'logout', 30)` and guarded revocation with `token.length <= 4096 && token.split('.').length === 3`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-029/030/031/032`).

### BE-030 — Medium (Phase 06): Unguarded `req.body` Destructuring Causing `500` on Missing Body
- **Files & Lines:** `backend/src/server/routes/diagnose.ts:105`, `backend/src/server/routes/auth.ts:340`
- **Evidence:** `POST /api/diagnose/adhoc` and `POST /api/auth/github/token` destructured `req.body` directly without checking for `undefined`/array/non-object, throwing `TypeError` (`500`) instead of `400`.
- **Remediation:** Defaulted non-object bodies cleanly to `{}` before destructuring.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-029/030/031/032`).

### BE-031 — Low (Phase 06): Unscrubbed Error Strings in Cron/Webhooks & Duplicate Prod Org Lookup
- **Files & Lines:** `backend/src/server/routes/cron.ts:51,66,88`, `backend/src/server/routes/webhooks.ts:178,198,253,277,355,369`
- **Evidence:** `cron.ts` returned raw `err.message` in `alertDispatch.error` JSON and logged unscrubbed errors; `webhooks.ts` logged/stored unscrubbed `err.message` and executed `orgRepo.findByGithubInstallationId()` twice back-to-back in production.
- **Remediation:** Applied `scrubSecrets(...).slice(0, 200)` across cron/webhook error responses and logs, and cached the production `installedOrg` lookup (`cachedOrg`).
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-029/030/031/032`).

### BE-032 — Low (Phase 06): Unnarrowed Query Params (`code`, `state`, `workspaceId`) Vulnerable to Array Parameters
- **Files & Lines:** `backend/src/server/routes/auth.ts:190-191`, `backend/src/server/routes/diagnose.ts:33`
- **Evidence:** `req.query.code`, `req.query.state`, and `req.query.workspaceId` were cast `as string` without `typeof === 'string'` narrowing; duplicate params (`?state[]=x&state[]=y`) pass arrays into `Buffer.from()` / `UUID_REGEX.test()`.
- **Remediation:** Narrowed all three with `typeof ... === 'string'`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-029/030/031/032`).

### BE-033 — High (Phase 07): Unfenced `workspace_sync_states` Transitions Allow Stale Sync Jobs to Overwrite Newer Requests
- **Files & Lines:** `backend/src/db/repositories/workspace-sync.repository.ts:144-245`, `backend/src/workers/processors/github-sync.processor.ts:114-125`
- **Evidence:** `markSyncing()` updated `workspace_sync_states` by `workspace_id` alone without checking `active_sync_request_id`, allowing a delayed/stale queued sync job to transition or clobber a newer request. Likewise, `markCompleted()` and `markTerminalFailure()` guarded only `encrypted_github_token` with `CASE WHEN` while unconditionally overwriting `status`, `organizations_synced`, `repositories_synced`, `retryable`, `last_error`, and `completed_at`.
- **Root Cause:** Missing `active_sync_request_id` compare-and-set predicate in the `WHERE` clause of sync state transitions.
- **Remediation:** Added `AND ($2::text IS NULL OR active_sync_request_id IS NULL OR active_sync_request_id = $2::text)` to `markSyncing()` and `AND ($4::text IS NULL OR active_sync_request_id IS NOT DISTINCT FROM $4::text)` to `markCompleted()` and `markTerminalFailure()`. Updated `processGitHubSyncJob()` to return `status: 'duplicate_ignored'` when `markSyncing()` returns `null` because a newer `syncRequestId` owns the row.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-033`).

### BE-034 — Medium (Phase 07): Production `GITHUB_APP_ID` Default Fallback & Unvalidated Installation Token Response
- **Files & Lines:** `backend/src/lib/github/app-auth.ts:73-102,172-182`
- **Evidence:** `generateAppJwt()` silently fell back to `'CHANGE_ME_GITHUB_APP_ID'` even when `NODE_ENV === 'production'` (previously tracked as **BE-INFO-06**). `getInstallationToken()` accepted empty/whitespace `data.token` and `NaN` `expires_at` timestamps when caching minted tokens.
- **Remediation:** Rejected missing `GITHUB_APP_ID` in production in `generateAppJwt()` (closing **BE-INFO-06**), and validated non-empty string `data.token` and `Number.isFinite(expiresAt)` before populating `installationTokenCache`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-034`).

### BE-035 — Medium (Phase 07): Missing `repoFullName`/`prNumber`/`runId` Validation & Unscrubbed Check Run / Rerun Data
- **Files & Lines:** `backend/src/lib/github/pr-reporter.ts:16-26,220-230,378-490,530-595`
- **Evidence:** `upsertPrStickyComment`, `createGitHubCheckRun`, and `triggerWorkflowRerun` interpolated `repoFullName` (and `prNumber`/`runId`) directly into GitHub REST paths without traversal/segment checks (`../`). `createGitHubCheckRun` did not pass `raw_details`, `summary`, or error messages through `scrubSecrets()`; `triggerWorkflowRerun` did not scrub error messages before logging/returning/persisting to `github_publication_attempts`.
- **Remediation:** Added `isValidRepoFullName()` (strict 2-segment regex rejecting `.`/`..` and embedded `..`) plus positive-integer guards for `prNumber` and `runId` before mock/live execution. Applied `scrubSecrets()` to Check Run `raw_details`, `summary`, and both Check Run and Rerun error recording/logging/returns.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-035`, incl. `503` → `PATCH` retry simulation).

### BE-036 — Medium (Phase 07): Loose Webhook Identity Type Checks & Malformed / Cross-Org Repo Sync Handling
- **Files & Lines:** `backend/src/server/routes/webhooks.ts:145-190`, `backend/src/lib/github/sync-service.ts:383-440,500-565`
- **Evidence:** The production webhook `422` guard accepted truthy non-integer/string IDs (e.g. `installation.id: "not-a-number"`) and omitted `githubJobId`. In `sync-service.ts`, `handleInstallationCreated` did not reject non-positive `installation.id` or blank `account.login`; neither `handleInstallationCreated` nor `handleRepositoriesAdded` validated repo entries or skipped repos already owned by a different `org_id`. Additionally, test execution caught that `handleRepositoriesAdded` and `handleRepositoriesRemoved` mapped raw `reposAdded`/`reposRemoved` for audit logging, throwing `TypeError` on `null` elements.
- **Remediation:** Enforced positive-integer checks for `installationId`, `githubRepoId`, `githubRunId`, and `githubJobId`, trimmed non-empty strings for `orgLogin`, `repoFullName`, and `commitSha`, and added `githubJobId` to the production `422` guard. Validated installation/repo fields and cross-org ownership (`existingRepo.org_id !== org.id`) in `sync-service.ts`, and logged only validated `acceptedRepos`/`acceptedRemoved` entries in audit events.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-036`).

### BE-037 — Low (Phase 07): Unchecked `parseInt` on Rate-Limit Headers & Uncancelled 3xx Redirect Bodies
- **Files & Lines:** `backend/src/lib/github/rate-limiter.ts:274-283`, `backend/src/lib/github/api-client.ts:322-335`
- **Evidence:** `GitHubRateLimiter.recordResponse()` parsed `x-ratelimit-{limit,remaining,reset,used}` with `parseInt()` without checking `Number.isFinite` or `resetEpoch > 0` (`NaN` poisoned cache/DB queries). `GitHubApiClient.executeWithRedirectHandling()` recursed on 3xx responses without cancelling the intermediate response body (socket retention risk under redirect chains).
- **Remediation:** Added `Number.isFinite` and `resetEpoch > 0` guards (plus safe fallback for `used`), and performed best-effort `await response.body?.cancel()` before recursing on 3xx hops.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-037`, incl. 401/403/404/410/429/502 + `AbortError` timeout matrix).

### BE-038 — Low (Phase 07): Unscrubbed Sync Failure Text Propagated to `workspace_sync_states.last_error`
- **Files & Lines:** `backend/src/lib/github/sync-service.ts:185`, `backend/src/workers/processors/github-sync.processor.ts:27`
- **Evidence:** `GitHubSyncService` wrapped upstream `err.message` into `GitHubSyncError` without `scrubSecrets()`, and `classifyGitHubSyncError()` forwarded raw `err.message` into `workspace_sync_states.last_error`.
- **Remediation:** Applied `scrubSecrets()` at both boundaries so tokens in upstream HTTP errors never persist into sync state or logs.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-038`, pagination interruption `page=1` → `page=2` `503`).

### BE-039 — High (Phase 08): Silent Job Loss on Worker `SIGKILL` via Permanent `hopper_processed_events` Claim
- **Files & Lines:** `backend/src/queue/consumer.ts:54-109`, `backend/supabase/migrations/0010_*.sql:290-339`, `0034_queue_processed_events_lease_and_recovery.sql`
- **Evidence:** `handleQueueMessage()` committed an entry into `hopper_processed_events` before processing and only deleted it in JS `catch`. If the worker crashed (`SIGKILL`/OOM), the row stayed permanently (never pruned by `hopper_prune_queue_coordination`). After `hopper_reap_expired_job_locks()` returned the job for retry, the next worker saw `claimProcessedEvent() === false` and silently marked the job `completed` (`duplicate_ignored`) without ever running it.
- **Root Cause:** `hopper_processed_events` did not distinguish uncommitted `in_flight` attempts from `completed` events.
- **Remediation:** Forward-only migration `0034_queue_processed_events_lease_and_recovery.sql` adds `status ('in_flight'|'completed')` and `lease_expires_at`, updates `hopper_claim_processed_event()` to insert `in_flight` with a 10m lease (reclaimable if expired), adds `hopper_complete_processed_event()`, and updates `hopper_reap_expired_job_locks()` to delete `in_flight` claims for reaped jobs while preserving `completed` rows (and keeping `0029`'s DLQ insert + `BE-017` ACL lock-down). `handleQueueMessage()` invokes `completeProcessedEvent()` on non-deferred success.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-039`, live PostgreSQL).

### BE-040 — High (Phase 08): Split `fail()`/`DLQ` Writes, Unlocked Pre-Read & Unscrubbed Queue Error Text
- **Files & Lines:** `backend/src/queue/job-store.ts:201-315`, `backend/src/queue/consumer.ts:187`
- **Evidence:** `PostgresJobStore.fail()` ran three separate auto-committed statements: an unlocked `SELECT attempts`, an `UPDATE` (marking `'dead'`), and a separate `INSERT INTO hopper_job_dead_letters`. A crash between `UPDATE` and `INSERT` left a job permanently `'dead'` with no dead-letter row. Moreover, `fail()`, `retry()`, and `consumer.ts`'s `markTerminalFailure()` persisted unscrubbed error strings into PostgreSQL.
- **Remediation:** Replaced the 3-step `fail()` with a single atomic PostgreSQL CTE (`UPDATE ... RETURNING` + `INSERT INTO hopper_job_dead_letters ... WHERE status = 'dead'`, computing exponential backoff + jitter inline), and applied `scrubSecrets()` across `fail()`, `retry()`, and `markTerminalFailure()`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-040/042/043`, live PostgreSQL).

### BE-041 — Medium (Phase 08): Lease-Loss Observability, Unfenced `processQueuedJob`, Cron Collision & Unclamped `maxAttempts`
- **Files & Lines:** `backend/src/queue/consumer.ts:133-197,226-250`, `backend/src/queue/job-store.ts:95-136`, `backend/src/server/routes/cron.ts:33-42`
- **Evidence:** `drainQueue()` discarded the boolean return of `store.renewLease()`; `processQueuedJob()` lacked an optional `workerId` fence; `cron.ts` built `workerId` from `Date.now()` (same-ms collision) and did not clamp `QUEUE_DRAIN_BATCH`; `enqueue()` allowed `maxAttempts <= 0`, creating permanently unclaimable jobs (`attempts < max_attempts`).
- **Remediation:** Logged lease loss warnings in `drainQueue()`, added optional `workerId` fencing to `processQueuedJob()`, switched cron `workerId` to `crypto.randomUUID()`, clamped `QUEUE_DRAIN_BATCH` to `1..100`, and clamped `maxAttempts` to `1..20` via `normalizeMaxAttempts()`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-040/042/043`, `BE-041/Phase08`).

### BE-042 — Medium (Phase 08): Missing Dead-Letter Replay Helper, Unclamped `WORKER_CONCURRENCY` & Unscrubbed Worker Errors
- **Files & Lines:** `backend/src/queue/job-store.ts:318-350,510-525`, `backend/src/workers/index.ts:70`, `backend/src/workers/worker-entry.ts:19-21`
- **Evidence:** Dead-letter recovery required ad-hoc SQL; `WORKER_CONCURRENCY` lacked `Number.isFinite` clamping (`NaN`/negative); worker poll-cycle logs emitted raw `err.message`.
- **Remediation:** Added atomic `requeueDeadLetter()` CTE on `PostgresJobStore` (removes DLQ row, clears processed-event claim, resets job to `pending`/`attempts = 0`/`available_at = NOW()`) and matching method on `InMemoryJobStore`; clamped `WORKER_CONCURRENCY` to `1..50`; applied `scrubSecrets()` to worker poll error logs.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-040/042/043`, live PostgreSQL).

### BE-043 — Low (Phase 08): Expired Processing Lease Could Self-Resurrect via `renewLease()`
- **Files & Lines:** `backend/src/queue/job-store.ts:305-316,480-488`
- **Evidence:** `renewLease()` checked `status = 'processing' AND locked_by = $2` without checking `lock_expires_at > NOW()`, allowing a stalled worker's delayed heartbeat to extend an already-expired lease before the reaper ran.
- **Remediation:** Added `AND (lock_expires_at IS NULL OR lock_expires_at > NOW())` to `PostgresJobStore.renewLease()` and matching guard in `InMemoryJobStore.renewLease()`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-040/042/043`, live PostgreSQL).

### BE-044 — Low (Phase 08): Unscrubbed Coordination Error Logs & `InMemoryJobStore` Parity Gaps
- **Files & Lines:** `backend/src/queue/coordination.ts:240,255,268,278`, `backend/src/queue/job-store.ts:383-411,488-505`
- **Evidence:** `PostgresCoordination` logged/returned raw `err.message` on DB failure; `InMemoryJobStore.enqueue()` deduplicated globally instead of per `(queueName, idempotencyKey)`; `InMemoryJobStore.reapExpired()` omitted default `lastError`.
- **Remediation:** Applied `scrubSecrets()` in `PostgresCoordination` catch handlers; scoped `InMemoryJobStore.enqueue()` uniqueness to `(queueName, idempotencyKey)` and populated `lastError` on reap.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-044/Phase08`).

### BE-045 — High (Phase 09): Truncated PEM Private Key Leak & Missing Provider/Cookie Secret Patterns
- **Files & Lines:** `backend/src/lib/parser/secret-scrubber.ts:43-98`
- **Evidence:** If a PEM private key was cut off by the 300 KB tail cap or 64 KB line cap before `-----END ...-----`, the block regex failed and leaked the entire base64 key material verbatim. Additionally, `gsk_` (Groq), `nvapi-` (NVIDIA NIM), `npm_` (npm tokens), and `Cookie:`/`Set-Cookie:` headers were not redacted.
- **Remediation:** Added bounded truncated-PEM fallback (`-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,32768}$` → `[REDACTED_PRIVATE_KEY_TRUNCATED]`) immediately after the full-block rule, plus Groq, NVIDIA NIM, npm, and Cookie/Set-Cookie patterns.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-045`).

### BE-046 — Medium (Phase 09): Tail Exit-Summary Truncation, Unstripped OSC/NUL/Bidi/CR Sequences & Framework Gaps
- **Files & Lines:** `backend/src/lib/parser/log-slicer.ts:81-145`, `backend/src/lib/parser/ansi-stripper.ts:1-22`
- **Evidence:** `sliceFailedStepLog()` built up to 69 lines from 3 anchor windows, added the final 8 lines, and then called `.slice(0, maxLines)` (`45`) — silently slicing off the exit summary. `stripAnsiAndRunnerNoise()` missed OSC hyperlinks, NUL bytes (`0x00`, which fail PostgreSQL UTF-8 `TEXT`), Unicode bidi overrides (`U+202A–202E`, `U+2066–2069`), and bare `\r` progress-bar overwrites. `cargo` and `playwright` frameworks were never detected.
- **Remediation:** Reserved the final `Math.min(8, maxLines)` lines *before* filling remaining slots with anchor windows; stripped OSC, NUL/C0 control bytes, bidi overrides, and bare `\r` progress prefixes (preserving `\r\n`); added `cargo` and `playwright` detection.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-046`).

### BE-047 — Medium (Phase 09, Closes `BE-INFO-04`): Byte-by-Byte Ring Buffer Loop & Zero-Byte Modulo Guard
- **Files & Lines:** `backend/src/lib/github/log-fetcher.ts:85-175`
- **Evidence:** `streamLogWithHeadTailBuffer()` iterated byte-by-byte in JS over every incoming chunk (tens of millions of iterations for large logs), and `headBytes = 0` or `tailBytes = 0` caused `% 0` (`NaN`).
- **Remediation:** Replaced the byte-by-byte loop with chunked `Uint8Array.set()` ring-buffer writes and contiguous 2-slice linearization, with explicit `safeHeadBytes`/`safeTailBytes` `>= 0` guards. Measured **10 MB processed in `3.06 ms` with `0.57 MB` heap delta**.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-047`).

### BE-048 — Low (Phase 09): Inaccurate `NormalizationEngine.scrubbedSecretCount`
- **Files & Lines:** `backend/src/engine/normalization/normalization.engine.ts:30-46`
- **Evidence:** `rawLog.length !== normalized.scrubbed.length ? 1 : 0` falsely reported `1` scrubbed secret whenever ANSI escape codes or GitHub timestamps were stripped.
- **Remediation:** Computed exact delta of `[REDACTED_[A-Z_]+]` markers between raw input and scrubbed output.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-048/049`).

### BE-049 — Medium (Phase 09): Prompt-Injection Closing Tag Not Neutralized in Agent `get_log_excerpt` Tool
- **Files & Lines:** `backend/src/lib/ai/gateway/orchestration/tool-registry.ts:138-150`
- **Evidence:** Unlike `prompt-builder.ts`'s `wrapUntrustedCiLog()`, `tool-registry.ts` wrapped `excerpt` in `<untrusted_ci_log>...</untrusted_ci_log>` without stripping closing tags or re-applying `scrubSecrets()`, enabling tag breakout in agent tool outputs.
- **Remediation:** Applied `scrubSecrets()` and stripped `</?untrusted_ci_log>` (case-insensitive) inside `excerpt` before wrapping.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-048/049`).

### BE-050 — Low (Phase 10): Unclamped `threshold` and `limit` in `FailureSignatureRepository`
- **Files & Lines:** `backend/src/db/repositories/failure-signature.repository.ts:9-15,35-52,188-257`
- **Evidence:** `findWithCrossRunTimeline`, `findTopFlaky`, `findTopFlakyForRepos`, and `findSimilarByEmbedding` passed caller-supplied `limit` and cosine `threshold` straight to SQL without clamping.
- **Remediation:** Added `clampLimit()` (`1..100`) across all four methods and clamped cosine `threshold` to `[0, 1]`. Kept repository vector validation dimension-agnostic so existing unit tests with compact mock vectors continue to pass (production provider dimension check enforced in `BE-053`).
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-050/053/054`, incl. 5-way concurrent live PG `upsert`).

### BE-051 — Medium (Phase 10): Fingerprinter `pid`→`port` Collision, Broken `\b/tmp` Regex & Docker/`.pnpm` Drift
- **Files & Lines:** `backend/src/lib/parser/fingerprinter.ts:100-124`
- **Evidence:**
  1. Line 117 replaced `\b(?:port|pid)\s+\d+\b` with literal `'port <NUM>'`, falsely colliding `pid 5432` and `port 5432`.
  2. Line 102 used `\b(?:\/tmp|\/var\/folders|...)`; because `/` is non-word, `/tmp/...` after whitespace **never matched** (caught by Phase 10 corpus test!).
  3. Missing `/github/workspace` (Docker action runner root) and `node_modules/.pnpm/<pkg>@<ver>` version normalization caused false-negative signature splits across runner/dependency bumps.
- **Remediation:** Preserved `$1 <NUM>` for `port`/`pid`, replaced `\b` with `(^|[\s("'=])` for `/tmp`/`/var/folders`, normalized `/github/workspace`, and normalized versions inside `node_modules` paths only (leaving assertion version literals strictly distinct).
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-051`).

### BE-053 — Low (Phase 10): Missing Exact `1536`-Dim Provider Check & Cosine `NaN`/Empty Guards
- **Files & Lines:** `backend/src/lib/ai/embeddings.ts:123-162`
- **Evidence:** `generateEmbedding()` accepted any non-empty array length from OpenAI instead of requiring `EMBEDDING_DIMENSION` (`1536`), and `computeCosineSimilarity()` did not explicitly guard empty arrays or non-finite values.
- **Remediation:** Enforced `vector.length !== EMBEDDING_DIMENSION` fallback on provider responses and added empty/non-finite guards in `computeCosineSimilarity()`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-050/053/054`).

### BE-054 — Low (Phase 10): Case-Sensitive `hasModifiedFileOverlap` & Stale "Bayesian" Docstring
- **Files & Lines:** `backend/src/engine/intelligence/intelligence.engine.ts:6,156-159`
- **Evidence:** `hasModifiedFileOverlap` used case-sensitive `.includes(f)` (inconsistent with `hasCodeChangeIntersection`'s `.toLowerCase()`), and the file docstring still said "Bayesian flakiness score" even though `flakiness-engine.ts` computes an additive heuristic (`modelType: 'heuristic'`).
- **Remediation:** Switched `hasModifiedFileOverlap` to case-insensitive matching and corrected the docstring.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-052`, `BE-050/053/054`).

### BE-055 — Medium (Phase 11): Unbounded `AI_MAX_RETRIES`, Concurrency & Timeout Env Parsing
- **Files & Lines:** `backend/src/lib/ai/gateway/gateway.ts:109-115,153-163,317-325`
- **Evidence:** `AI_MAX_RETRIES` had no upper cap (e.g., `500` would trigger `501` billed attempts per provider); `AI_REQUEST_TIMEOUT_MS`, `AI_OVERALL_DEADLINE_MS`, `AI_RETRY_INITIAL_DELAY_MS`, and `AI_MAX_CONCURRENT_REQUESTS` also accepted arbitrarily large integers.
- **Remediation:** Added optional `max` cap parameter to `envInt()`: capped retries to `0..5`, concurrency to `1..100`, per-request timeout to `<= 120s`, overall deadline to `<= 300s`, and initial retry delay to `<= 30s`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-055`, verifies `AI_MAX_RETRIES=500` yields exactly `6` calls).

### BE-056 — Medium (Phase 11): Grounding Validator Whitespace & Short-Line Reverse-Substring False Positives
- **Files & Lines:** `backend/src/lib/ai/diagnosis/grounding-validator.ts:15-26`
- **Evidence:** `source.some((line) => line.includes(cited) || cited.includes(line))` marked whitespace-only citations (`"   "`, `"\t"`) and fabricated lines containing a short punctuation line from the log (e.g. `"}"`) as `grounding_verified = true`.
- **Remediation:** Rejected empty trimmed citations (`if (!cited) return false`) and required `line.length >= 6` before allowing reverse `cited.includes(line)` matching.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-056`).

### BE-057 — Low (Phase 11): Uncancelled Transient Retry Bodies in `provider-runner.ts` & Stale Tool Description
- **Files & Lines:** `backend/src/lib/ai/diagnosis/provider-runner.ts:134-156`, `backend/src/lib/ai/gateway/orchestration/tool-registry.ts:191`
- **Evidence:** `fetchWithBoundedRetry()` did not cancel `response.body` before sleeping/retrying on transient `429`/`503`/`504` responses (socket retention risk). `get_flakiness_statistics` tool description still claimed "Bayesian flakiness score".
- **Remediation:** Added best-effort `await response.body?.cancel()` before retry sleep and deadline exit in `provider-runner.ts`; aligned `get_flakiness_statistics` description with additive heuristic (`2–99`).
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-057/058`).

### BE-058 — Medium (Phase 12): Unscrubbed Error Messages in `metrics-snapshot.ts`
- **Files & Lines:** `backend/src/lib/observability/metrics-snapshot.ts:91-97,162-168,220-226`
- **Evidence:** Catch handlers for `database.error`, `queue.error`, and `aiGateway24h.error` returned raw `error.message` without calling `scrubSecrets()`, risking credential or connection-URI leakage through `/api/metrics` and alert evaluations.
- **Remediation:** Applied `scrubSecrets(...).slice(0, 200)` across all three error paths.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-058/059/060`).

### BE-059 — Medium (Phase 12): Uncancelled Error Bodies & Unbounded `COOLDOWN_MS` in `alert-dispatch.ts`
- **Files & Lines:** `backend/src/lib/observability/alert-dispatch.ts:53-61,127-136`
- **Evidence:** `COOLDOWN_MS` parsed `ALERT_COOLDOWN_CRITICAL_MS`/`ALERT_COOLDOWN_WARNING_MS` with bare `Number(...)` (accepting `NaN` or negative values), and `sendWithRetry()` did not cancel `!res.ok` response bodies before retrying.
- **Remediation:** Added `parseCooldownMs()` (`Number.isFinite(n) && n >= 0`) and best-effort `await res.body?.cancel()` before retry sleep on non-OK HTTP responses.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-058/059/060`).

### BE-060 — High (Phase 12): Negative/NaN Token Credit Bypass & Orphaned `reconcileExpiredReservations()`
- **Files & Lines:** `backend/src/lib/ai/budget-controller.ts:468-480`, `backend/src/server/routes/cron.ts:46-52,73`
- **Evidence:** `AiBudgetController.settleReservation()` rounded `promptTokens`, `completionTokens`, `cacheWriteTokens`, `cacheReadTokens`, and `latencyMs` without clamping negative or non-finite values (allowing negative token counts to credit spend back into `ai_budget_ledgers`). Additionally, `reconcileExpiredReservations()` had **zero callers** anywhere in `backend/src/`, meaning crashed pre-flight reservations held `reserved_spend_usd` indefinitely.
- **Remediation:** Added `safeTokens()` (`Number.isFinite(n) && n > 0 ? Math.round(n) : 0`) and clamped `latencyMs >= 0` in `settleReservation()`, and wired best-effort `new AiBudgetController().reconcileExpiredReservations()` into `POST /api/cron/queue-drain` returning `budgetReconciled`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-058/059/060`, live PG: 6-way concurrent race yields `2` allowed / `4` rejected, negative/NaN tokens clamp to `0`, duplicate settle idempotent, expired reservation reconciled).

### BE-061 — Medium (Phase 04): `createSessionToken()` Allowed `DEFAULT_DEV_JWT_SECRET` in Production
- **Files & Lines:** `backend/src/lib/github/user-auth.ts:343-345`
- **Evidence:** Unlike `resolveOAuthStateSecret()` and `verifyJwtToken()`, `createSessionToken()` checked only `if (isProduction && !configuredSecret)` and did not reject `DEFAULT_DEV_JWT_SECRET`.
- **Remediation:** Added `|| configuredSecret === DEFAULT_DEV_JWT_SECRET` while preserving the existing production error message contract (`auth-verification.test.ts` #14).
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-061/062/063/064/065/066`).

### BE-062 — Medium (Phase 04): Unscrubbed OAuth Token Exchange Errors & Empty `access_token`
- **Files & Lines:** `backend/src/lib/github/user-auth.ts:141-155`
- **Evidence:** `exchangeCodeForToken()` interpolated raw upstream `errorText` into thrown errors without `scrubSecrets()`, and did not validate that `data.access_token` is a non-empty string before returning.
- **Remediation:** Applied `scrubSecrets(...).slice(0, 200)` to upstream HTTP and OAuth error messages and rejected missing/blank `data.access_token`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-061/062/063/064/065/066`).

### BE-063 — Low/Medium (Phase 04): Unnarrowed `error`/`error_description` Query Params on OAuth Callback
- **Files & Lines:** `backend/src/server/routes/auth.ts:177-178`
- **Evidence:** `GET /api/auth/github/callback` cast `req.query.error` and `req.query.error_description` with `as string | undefined`; duplicate array parameters (`?error[]=a&error_description[]=x`) bypassed narrowing and risked `TypeError` (`500`) on `.slice(0, 200)`.
- **Remediation:** Narrowed both query params with `typeof ... === 'string'`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-061/062/063/064/065/066`).

### BE-064 — Medium (Phase 04): `POST /api/auth/logout` Swallowed `429` Rate Limit as `503` & Cleared Cookie
- **Files & Lines:** `backend/src/server/routes/auth.ts:422-450`
- **Evidence:** `enforceAuthRateLimit(req, 'logout', 30)` sat inside the blanket revocation `catch` block that cleared `hopper_session` and converted every exception into `503 SESSION_REVOCATION_UNAVAILABLE`.
- **Remediation:** Isolated `enforceAuthRateLimit()` in its own `try/catch` that forwards rate-limit errors (`429`) directly without clearing the session cookie.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-061/062/063/064/065/066`).

### BE-065 — Low (Phase 04): Unscrubbed Sync Warning & Missing Injected `workspaceRepo` on `/session`
- **Files & Lines:** `backend/src/server/routes/auth.ts:129,595`
- **Evidence:** `stageAndEnqueueGitHubSync()` logged raw `syncErr?.message` without `scrubSecrets()`, and `GET /api/auth/session` called `optionalAuth(userProfileRepo)` without forwarding the injected `workspaceRepo`.
- **Remediation:** Scrubbed and truncated the warning log and forwarded `workspaceRepo` to `optionalAuth(userProfileRepo, workspaceRepo)`.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-061/062/063/064/065/066`).

### BE-066 — Medium (Phase 04): Premature Local Revocation Cache Write Caused Split-Brain Logout on DB Failure
- **Files & Lines:** `backend/src/lib/security/session-revocation.ts:40-52`
- **Evidence:** `revokeJwtToken()` inserted into `localRevokedCache` *before* `await db.query('INSERT INTO hopper_revoked_tokens ...')` succeeded. If PostgreSQL failed (`503`), the local instance rejected the token as revoked while sibling instances continued accepting it.
- **Remediation:** Moved `cacheRevokedHash(hash, expMs)` to execute strictly after durable PostgreSQL persistence succeeds.
- **Regression Test:** `backend/tests/backend-deep-audit.test.ts` (`BE-061/062/063/064/065/066`).

---

## Deferred / Informational Findings (Documented, Not Modified)

| ID | Severity | Location | Finding & Reason Deferred |
|---|---|---|---|
| **BE-INFO-01** | Medium (Deferred) | `lib/security/ssrf-guard.ts:158-175` | DNS rebinding TOCTOU between `assertSafeOutboundUrl()` and subsequent `fetch()`. Full pinning requires a custom `undici` dispatcher (avoided adding new dependency per rule #7). Outbound GitHub/Slack/Discord hosts remain strictly allowlisted with `redirect: 'error'` / manual hop validation. |
| **BE-INFO-02** | Low/Medium (Deferred) | `server/middleware/auth.ts:274,295` | `resolveLinkedIdentity` reads `payload.user_metadata?.provider_id` as fallback when `payload.github_user_id` is absent (Supabase GitHub JWT convention). Recommend verifying Supabase project configuration prevents user mutation of `provider_id` or moving to server-verified `identities` claim. |
| **BE-INFO-03** | Low | `db/migrator.ts:65-85` | No `schema_migrations` tracking table; all 31 idempotent SQL migrations are re-applied on each `migrate` invocation. |
| **BE-INFO-04** | Low (**CLOSED**) | `lib/github/log-fetcher.ts:85-175` | **Closed by BE-047:** Replaced byte-by-byte loop with chunked `Uint8Array.set()` ring buffer (`3.06 ms` / 10 MB). |
| **BE-INFO-05** | Low | `lib/security/credential-crypto.ts:31` | Static scrypt salt `'hopper-envelope-v1-salt'` used only when a non-32-byte passphrase is supplied (unaffected when `HOPPER_ENCRYPTION_KEY` is a 32-byte hex/base64 key). |
| **BE-INFO-06** | Low (**CLOSED**) | `lib/github/app-auth.ts:76` | **Closed by BE-034:** `generateAppJwt()` now throws in production when `GITHUB_APP_ID` is unset. |
| **BE-INFO-07** | Informational | `queue/coordination.ts:141` | `claimWebhookDelivery(deliveryId)` ignores its optional `ttlSeconds` parameter; claims persist until the 24h prune job (stricter than 600s for OAuth state replay). |
| **BE-INFO-08** | Low | `workers/processors/slack-alert.processor.ts:231-236` | Overwrites `failure_signatures.flakiness_score` with a single-occurrence (`totalOccurrences: 1`) score during Slack alert evaluation. Left unchanged pending dedicated flakiness history schema (`0032_*`). |
| **BE-INFO-09** | Low | `server/routes/admin-feedback.ts:157`, `admin-security-reports.ts:138` | Assignee existence is verified, but assignee platform role (`is_feedback_admin` / `is_security_reviewer`) is not enforced on assignment. |
| **BE-INFO-10** | Informational | `server/routes/auth.ts:147` | `ageVerified=true` query param on `GET /api/auth/github` is standard self-attestation (signed into HMAC state cookie). |
| **BE-INFO-11** | Medium (Deferred) | `server/index.ts:31-35` | `runMigrations()` runs fire-and-forget in parallel with `app.listen(port)`. Kept non-blocking for local orchestration startup; production should rely on CI/deploy migration step (`AUTO_MIGRATE=false`). |
| **BE-INFO-12** | Low (Contract) | `server/app.ts:366-419` | `/api/health` intentionally returns HTTP `200` with `status: "degraded"` per `health-api.test.ts:60`, and includes PostgreSQL `version()` string (no credentials or hostnames). |
| **BE-INFO-13** | Low | `db/repositories/{feedback,security-report}.repository.ts` | Both repositories invoke global `withTransaction()` directly rather than honoring an injected `this.executor` (relevant only when callers pass a custom transaction executor). |
| **BE-INFO-14** | Low | `supabase/migrations/0029_*.sql:127,140` | `hopper_begin_webhook_delivery()` dead-letter `UPDATE` statements filter only by `delivery_id` (narrow race if state changed between `SELECT` and `UPDATE`; guard with `AND state = ... AND attempts >= v_max_attempts` in a future migration). |
| **BE-INFO-15** | Low | `supabase/migrations/0002_hnsw_index.sql` | `CREATE INDEX CONCURRENTLY IF NOT EXISTS` runs non-transactionally; a partial build failure leaves an `INVALID` index that `IF NOT EXISTS` silently skips. Verified `indisvalid = true` in `hopper-postgres` and post-restart ephemeral DB. |
| **BE-INFO-16** | Low | `supabase/migrations/0001_*.sql`, `0012_*.sql` | `ai_cost_reservations_modify` has asymmetric `USING` (any workspace member) vs `WITH CHECK` (admin/owner). `ai_cost_reservations.{failure_id,repo_id}` lack FKs. `flakiness_score`, `flaky_confidence`, `total_occurrences`, and `attempts` lack range `CHECK` constraints. |
| **BE-INFO-17** | Info | `db/repositories/failure-signature.repository.ts:211-222` | `idx_failure_signatures_embedding_hnsw` is global across all repos while `findSimilarByEmbedding` filters `WHERE repo_id = $1`. Verified usable without `repo_id` filter (`Index Scan using idx_failure_signatures_embedding_hnsw`); at high repo skew consider `hnsw.iterative_scan` or over-fetching. |
| **BE-INFO-18** | Low | Schema (`0001`–`0032`) / `workflow-failure.repository.ts` | 15 remaining low-traffic FKs (audit/history `user_profiles(id)` refs + unused `workspace_invitations`) remain unindexed; 11 infrastructure tables have `rls_enabled=t` without `FORCE RLS`; `failure_signatures.signature_hash` is `CHAR(64)` (`bpchar`), so `::text` casts bypass `idx_failure_signatures_signature_hash` (untyped `node-pg` binds use it); `workflow-failure.repository.ts` duplicates `listRecentByRepo`/`listByRepoId` without `limit` clamping; `diagnostic-report.repository.ts:122` uses non-sargable `COALESCE(r.workspace_id, o.workspace_id) = $1`. |
| **BE-INFO-19** | Info | `routes/{cron,webhooks}.ts`, `routes/{workspaces,repositories}.ts` | `cron.ts` and `webhooks.ts` return `{ error: '...' }` rather than the global `{ success: false, error: { code, message }, requestId }` envelope (preserved for existing webhook/cron contract tests). `GET /api/workspaces/:id/members` and `GET /api/repositories` return unbounded lists (safe at current scale; consider cursor pagination later). `POST /api/auth/github/token` (retired in prod behind `INTERNAL_SERVICE_KEY`) and `POST /api/auth/supabase/sync` (tested by `supabase-github-oauth.test.ts`) have no frontend callers and were intentionally retained. |
| **BE-INFO-20** | Info | `lib/github/{sync-service,rate-limiter,pr-reporter}.ts` | Non-production `githubToken.includes('mock')` heuristic (`sync-service.ts:124`) could treat a real dev token containing `"mock"` as synthetic; `rate-limiter.ts:314` has a harmless `CASE WHEN $7 >= 200 AND $7 < 300 THEN 0 ELSE 0 END` tautology on initial insert; out-of-order `installation.created` replayed after `installation.deleted` with the exact same `installation_id` could reactivate the row (GitHub normally assigns a new `installation.id` on reinstall); pagination is intentionally bounded at 5 org pages (500), 10 repo pages (1,000), and 10 PR comment pages (1,000). |
| **BE-INFO-21** | Info | `queue/consumer.ts:82-93`, `vercel.json:13-19` | `process-slack-alert` intentionally treats Slack/Discord webhook delivery failures as non-fatal `deliveryWarning` results rather than retrying (the CI diagnosis is already persisted; pinned by `slack-alert.test.ts` / `queue-consumer.test.ts`). Vercel Queues (`queue/v2beta`) is **not enabled** because Hopper's backend runs as a container service; `vercel.json` `schedules.queue-drain` (`*/15 * * * *` `POST /api/cron/queue-drain`) is the authoritative production consumer (pinned by `queue-production-contract.test.ts`). |
| **BE-INFO-22** | Info | `lib/parser/secret-scrubber.ts:95`, `engine/ingestion/ingestion.engine.ts:104-110` | Direct callers passing >2 MB directly to `scrubSecrets()` are head-sliced to 2 MB (`normalizeFailureLog`/`log-slicer` preserve head 150 KB + tail 450 KB cleanly beforehand); GitHub `/actions/jobs/{id}/logs` streams raw text (no ZIP archive decompression in app code; HTTP compression handled by Node/undici); `IngestionEngine` retains `|| 0` fallbacks only for legacy unit tests while production `routes/webhooks.ts` enforces strict `422` (`BE-036`). |
| **BE-INFO-23** | Info | `lib/moat/flakiness-engine.ts`, `AGENTS.md` §1 | `flakiness-engine.ts` implements an **additive 2–99 heuristic** (`modelType: 'heuristic'`), NOT a calibrated Bayesian posterior probability ($P(\text{flaky} \mid k,n)$). `infra_transient` matches (`ETIMEDOUT`, `exit code 137`) intentionally return `score: 2` even with prior retries (pinned by `flakiness.test.ts`). Verified exact math via `BE-052` test. Consider updating `AGENTS.md` §1 prose from "Bayesian heuristics" to "additive heuristic" and migrating to timestamped per-run Beta-Binomial calibration when observation history is persisted. |
