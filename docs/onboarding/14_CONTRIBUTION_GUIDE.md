# 14 — Contribution & Engineering Workflow Guide

Follow this checklist whenever adding a feature, fixing a bug, or updating documentation in Hopper.

---

## 1. Git & Branch Policy (`AGENTS.md` §5.4)

- **`main`-Only Workflow:** Do **not** create feature/fix branches (`feat/*`, `fix/*`, `chore/*`) or preview branch builds. Both `.github/workflows/*.yml` and `vercel.json` (`git.deploymentEnabled: { "**": false, "main": true }`) restrict automated CI and deployments to `main`.
- **Commit Hygiene:** Keep commits clean, tested, and consolidated so Vercel Container Registry's Hobby 50-image limit for `backend` is respected. Never force-push or rewrite published history.

---

## 2. Non-Negotiable Engineering Rules

1. **Strict TypeScript + Zod at Boundaries:** Avoid `any`; validate inputs and external/API payloads with Zod (`backend/src/engine/types.ts`, `frontend/src/api/schema.ts`, route schemas).
2. **Standard Error Format:** Backend routes throw `ApiError` (`backend/src/server/middleware/error-handler.ts`), never custom ad-hoc error payloads.
3. **Tenant Scoping Mandatory:** Every authenticated backend endpoint must resolve `req.userProfileId` and check workspace/organization membership via `canAccessWorkspace` or `requireWorkspaceRole`. Never run unscoped queries across multi-tenant tables.
4. **Forward-Only SQL Migrations:** Put schema changes in a new numbered file (e.g. `0035_your_change.sql`) using idempotent DDL (`IF NOT EXISTS`, `CREATE POLICY ...`), and add `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` on every new public table. Never edit migrations `0001`–`0034`.
5. **Secret Scrubbing Before Storage or AI:** Any failure log path must go through `normalizeFailureLog` / `scrubSecrets` before persisting or calling an AI provider.
6. **Zero Retired Architecture:** Never reintroduce Redis, `ioredis`, `bullmq`, `@vercel/queue`, Cloudflare Workers/Pages, `wrangler`, or Stripe billing.
7. **Reuse Shared Frontend Helpers:** Use `ROUTES` (`frontend/src/lib/routes.ts`), `request()` (`frontend/src/api/client.ts`), and `useSyncGitHubMutation` / `classifySyncError` / `useOnSyncComplete` (`frontend/src/api/hooks.ts`).
8. **Synchronize Docs with Code Changes:** If you modify routes, env vars, DB tables, or engine stages, update the relevant `docs/onboarding/` page plus [`docs/project/CURRENT_STATE.md`](../project/CURRENT_STATE.md) / [`docs/development/REPOSITORY_MAINTENANCE.md`](../development/REPOSITORY_MAINTENANCE.md) in the same commit.

---

## 3. Pre-Commit Verification Checklist

Before committing and pushing to `origin/main`, run:

```bash
npm run repo:hygiene
python3 scripts/ci/validate-workflows.py
python3 scripts/ci/verify-no-committed-secrets.py
npm run lint
npm run test:frontend
npm test
npm run build
```

For UI, routing, auth, or navigation changes, also run:

```bash
npm --prefix frontend run test:e2e
```
