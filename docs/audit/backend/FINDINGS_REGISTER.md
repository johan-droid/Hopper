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

---

## Deferred / Informational Findings (Documented, Not Modified)

| ID | Severity | Location | Finding & Reason Deferred |
|---|---|---|---|
| **BE-INFO-01** | Medium (Deferred) | `lib/security/ssrf-guard.ts:158-175` | DNS rebinding TOCTOU between `assertSafeOutboundUrl()` and subsequent `fetch()`. Full pinning requires a custom `undici` dispatcher (avoided adding new dependency per rule #7). Outbound GitHub/Slack/Discord hosts remain strictly allowlisted with `redirect: 'error'` / manual hop validation. |
| **BE-INFO-02** | Low/Medium (Deferred) | `server/middleware/auth.ts:274,295` | `resolveLinkedIdentity` reads `payload.user_metadata?.provider_id` as fallback when `payload.github_user_id` is absent (Supabase GitHub JWT convention). Recommend verifying Supabase project configuration prevents user mutation of `provider_id` or moving to server-verified `identities` claim. |
| **BE-INFO-03** | Low | `db/migrator.ts:65-85` | No `schema_migrations` tracking table; all 31 idempotent SQL migrations are re-applied on each `migrate` invocation. |
| **BE-INFO-04** | Low | `lib/github/log-fetcher.ts:116-124` | Byte-by-byte JS loop in `streamLogWithHeadTailBuffer` (bounded O(1) memory, sub-optimal CPU for 50MB logs vs `Uint8Array.set()` slices). |
| **BE-INFO-05** | Low | `lib/security/credential-crypto.ts:31` | Static scrypt salt `'hopper-envelope-v1-salt'` used only when a non-32-byte passphrase is supplied (unaffected when `HOPPER_ENCRYPTION_KEY` is a 32-byte hex/base64 key). |
| **BE-INFO-06** | Low | `lib/github/app-auth.ts:76` | `generateAppJwt()` falls back to `'CHANGE_ME_GITHUB_APP_ID'` if `GITHUB_APP_ID` is unset rather than throwing in production startup validation. |
| **BE-INFO-07** | Informational | `queue/coordination.ts:141` | `claimWebhookDelivery(deliveryId)` ignores its optional `ttlSeconds` parameter; claims persist until the 24h prune job (stricter than 600s for OAuth state replay). |
| **BE-INFO-08** | Low | `workers/processors/slack-alert.processor.ts:231-236` | Overwrites `failure_signatures.flakiness_score` with a single-occurrence (`totalOccurrences: 1`) score during Slack alert evaluation. Left unchanged pending dedicated flakiness history schema (`0032_*`). |
| **BE-INFO-09** | Low | `server/routes/admin-feedback.ts:157`, `admin-security-reports.ts:138` | Assignee existence is verified, but assignee platform role (`is_feedback_admin` / `is_security_reviewer`) is not enforced on assignment. |
| **BE-INFO-10** | Informational | `server/routes/auth.ts:147` | `ageVerified=true` query param on `GET /api/auth/github` is standard self-attestation (signed into HMAC state cookie). |
| **BE-INFO-11** | Medium (Deferred) | `server/index.ts:31-35` | `runMigrations()` runs fire-and-forget in parallel with `app.listen(port)`. Kept non-blocking for local orchestration startup; production should rely on CI/deploy migration step (`AUTO_MIGRATE=false`). |
| **BE-INFO-12** | Low (Contract) | `server/app.ts:366-419` | `/api/health` intentionally returns HTTP `200` with `status: "degraded"` per `health-api.test.ts:60`, and includes PostgreSQL `version()` string (no credentials or hostnames). |
