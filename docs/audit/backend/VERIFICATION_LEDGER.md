# Hopper Backend Verification Ledger

**Branch:** `audit/backend-deep-inspection`  
**Base Commit:** `f4d3796`  
**Date:** 2026-12-22  
**Database:** Local `hopper-postgres` (PostgreSQL **16.16** + `pgvector` **1.0.0**, migrations `0001`–`0034`)

---

## Executed Verification Commands

| Check | Command | Result | Evidence |
|---|---|---|---|
| Typecheck (Backend + Frontend) | `npm run lint` | **PASS** | Backend `4.6s`, Frontend `1.8s` (`0` errors) |
| Backend Test Suite (full + new regression suite) | `npm test` | **PASS** | **68/68 test files, 530/530 tests passed** (`33.16s`, `0` failed, `0` skipped) — updated after Phase 04 |
| New Audit Regression Suite | `backend/tests/backend-deep-audit.test.ts` | **PASS** | **41/41 tests passed** (`494ms`) covering `BE-001`–`BE-010`, `BE-012`, `BE-013`, `BE-015`, `BE-016`, `BE-019`, `BE-020`, `BE-022`, `BE-024`–`BE-066` |
| RLS & Function Privilege Suite | `backend/tests/rls-coverage.test.ts` | **PASS** | All `public` tables RLS-enabled, 0 `anon`/`authenticated` table grants, 0 `PUBLIC`/`anon`/`authenticated` custom function `EXECUTE` grants (**BE-017**, incl. `0034` functions), `hopper_app` writes AI telemetry (**BE-018**), blocks cross-tenant `NULL`-workspace repo insert & privilege self-escalation (**BE-023**) |
| Backend Production Build | `npm run build:backend` | **PASS** | `dist/` JS (`119ms`) + `.d.ts` (`9075ms`) artifacts generated cleanly |
| 10 MB Log Stream Benchmark | `node` (`dist/index.js`) | **PASS** | `streamLogWithHeadTailBuffer`: **`3.06 ms`**, **`0.57 MB` heap delta**, **`327,745` bytes** retained (**BE-047**) |
| Migration Idempotency (`0034`) | `psql` (`hopper_db`, applied twice) | **PASS** | Both runs exited `0` with `NOTICE: already exists, skipping` on re-run; `migrations.test.ts` verified `33` transactional migrations |
| Tenant-Context Pooling Probe | `psql` (`BEGIN` / `COMMIT` / `ROLLBACK`) | **PASS** | `set_config(..., true)` clears both `request.jwt.claim.sub` and `app.current_workspace_id` cleanly |
| Historical Migration Integrity | `git diff -- backend/supabase/migrations/00[0-2]* backend/supabase/migrations/003[0-3]*` | **PASS** | Empty diff; only forward-only `0034_queue_processed_events_lease_and_recovery.sql` added in Phase 08 |
| Frontend Unit Tests | `npm run test:frontend` | **PASS** | **15/15 test files, 116/116 tests passed** (`1.13s`, unchanged frontend) |
| Secret Hygiene Scan | `python3 scripts/ci/verify-no-committed-secrets.py` | **PASS** | Zero committed secrets detected |
| Tracked `.env` Guard | `git ls-files backend/.env` | **PASS** | Empty output (untracked) |
| Live DB Post-0032 State | `psql` (`hopper_db`) | **VERIFIED** | 40 `public` tables, 40/40 RLS enabled, 29/40 `FORCE RLS`, **140 indexes** (+7 hot, −2 dup), **69 RLS policies** (+2), 0 migration-tracking tables; `anon` blocked from `hopper_prune_operational_records` & `get_user_workspace_ids` |
| Ephemeral Migration, Recovery & Backup Drills | `pgvector/pgvector:pg16` (disposable container) | **PASS** | Fresh `0001–0031` w/ Supabase roles (`199ms`), repeat idempotent (`162ms`), concurrent 2× advisory lock (`323ms`), rollback (`0` rows persisted), `pg_terminate_backend` (`57P01`, pool recovered), container restart (`40` tables, `40` RLS, HNSW `indisvalid=t`), `pg_dump -Fc` → `pg_restore` parity (`40/40` tables, `40/40` RLS, `135/135` indexes, `67/67` policies, `155/155` procs, `1/1` `vector` ext); vanilla PG16 w/o Supabase roles failed at `0022` (`BE-019`) |

---

## Review Checks Completed

- **Historical migrations untouched:** `git diff -- backend/supabase/migrations/00[0-2]* backend/supabase/migrations/003[0-2]*` is empty; only forward-only `0032` (Phase 03) and `0033` (Phase 05) were added.
- **Note on Docker `pg_hba.conf`:** The official `pgvector/pgvector:pg16` image sets `host all all 127.0.0.1 trust` inside the container, so in-container password-login tests against `127.0.0.1` bypass SCRAM verification; password rejection checks must be run over a `scram-sha-256` rule (e.g., host port).
- **No new npm dependencies:** `package.json` / `package-lock.json` untouched.
- **Architecture preserved:** Express 4, PostgreSQL 16 durable outbox, Vercel deployment. No Redis, BullMQ, Cloudflare, or billing introduced.
- **Independent self-review catch during verification:**
  1. Initial `BE-003` edit skipped foreign orgs without recording them in `skippedOrgLogins`, allowing repo loop fallback to `personalOrg.id` — fixed and re-verified.
  2. Initial `BE-011` `checkQueueHealth()` returned a static string that broke `queue-lifecycle.test.ts` exact message assertion — updated to return `scrubSecrets(err.message).slice(0, 200)` preserving both safety and contract.
  3. Initial `db/client.ts` edit leaked clients on the happy path — immediately caught on diff inspection and fixed with `try / catch / finally { client.release(releaseErr); }`.
  4. `github-sync-lifecycle.test.ts` collided with a stale local `octocat` row (`installation_id = 42`), proving `BE-003` blocks cross-tenant writes on real PostgreSQL — updated test to generate isolated IDs and clean up in `finally` with zero weakened assertions.
  5. Phase 07 `BE-036` regression test caught an additional `TypeError` crash when `repositories_added` / `repositories_removed` contained `null` entries during audit-event mapping in `sync-service.ts` — fixed by recording only validated `acceptedRepos`/`acceptedRemoved` entries and verified with regression assertions.

---

## Not Executed in This Audit Pass

- Frontend production build (`npm run build:frontend`) and Playwright browser E2E (`frontend/e2e/`) were not re-run since zero frontend source files were modified on this branch.
- Live GitHub App integration (real private key token minting, public webhook delivery, real PR comment/check-run API calls) was not executed; Phase 07 verified all failure and lifecycle paths offline via test seams and realistic fixtures.
- Full CI run on GitHub Actions has not been triggered yet (changes are committed on local branch `audit/backend-deep-inspection`, not pushed to `main` per audit rule #15).
- See [FINAL_VERIFICATION_LEDGER.md](./FINAL_VERIFICATION_LEDGER.md) for the complete Phase 13 verification ladder (`npm audit`, `test:frontend`, `test:local`, `test:smoke`, prod-parity smoke test, and `build:frontend`).
- **Live Vercel & GitHub Actions verification (2026-12-22):**
  - PR #24 (`8758c34`) fixed the 10 CI backend test failures (`runtime-config.test.ts` + `BE-034` + `BE-036`) and bumped `NODE_VERSION: '22'`: CI run `51127393395` **PASS** (`Typecheck · Tests · Build`, `End-to-End`, `Migration Validation`, `Vercel Config Validation`, `Security Gate`); `main` run `51127523347` passed 4/5 jobs (`End-to-End` had 1 desktop race flake in `onboarding.spec.ts:362`, fixed on `fix/hopper-full-stack-runner-vercel-remediation`).
  - Live `vercel curl /api/health --deployment https://hopper-rho.vercel.app`: **`200 healthy`** (`PostgreSQL 17.11`, `hasPgvector: true`, `queue: pending=0 completed=14 failed=0 dead=0 deadLetters=0`); `vercel curl /api/metrics`: **`401 UNAUTHORIZED`**.
  - Unauthenticated `curl https://hopper-rho.vercel.app/api/health`: **`HTTP 302`** (`Protected by Vercel Authentication`).
  - Active VCR repo `backend` is at **50/50 images** (`denied: repository has reached the maximum allowed number of images`), blocking pushes until old images are pruned with human approval (`--confirm-name`).
