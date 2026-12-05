# Hopper — Cloudflare Rollback Runbook (Revert to Vercel)

> **Rollback Target Project:** `hopper` (`prj_nlXgF5GcfmIsopOUV1ncQK9HCPTC`) on Vercel (`team_lVNwJdBNHqTE5AC2NvcXTNqf`)  
> **Active Fallback Alias:** `https://hopper-rho.vercel.app`  
> **Preserved Vercel Artifacts:** `vercel.json`, `frontend/vercel.json`, `backend/Dockerfile`, `frontend/app/`

---

## When to Trigger Rollback

Initiate rollback immediately if post-cutover verification (`scripts/ci/verify-deployment.sh`) fails, Worker CPU/error budgets spike, Hyperdrive connection errors impact `/api/health`, or webhook signature/ingestion latency regresses.

---

## Zero-Data-Loss Rollback Procedure (< 5 Minutes)

Because Hopper keeps all durable state in **Supabase PostgreSQL 16 + `pgvector`** (both `hopper_job_queue` outbox rows and tenant/signature/report records), switching traffic back to Vercel drops zero queued webhooks or diagnoses.

### Step 1: Repoint External Webhooks & OAuth Callbacks
1. **GitHub App Settings -> Webhook URL:** Switch back to `https://hopper-rho.vercel.app/api/webhooks/github` (secret `GITHUB_APP_WEBHOOK_SECRET` is shared/identical).
2. **GitHub OAuth App -> Callback URL:** Confirm `https://hopper-rho.vercel.app/api/auth/github/callback` (or `/auth`) is still authorized.
3. **Stripe Webhooks (if enabled):** Repoint endpoint to `https://hopper-rho.vercel.app/api/webhooks/stripe`.

### Step 2: Restore DNS / Custom Domain (If Mapped to Cloudflare Workers)
- Update custom domain DNS record or Cloudflare Origin Route back to the Vercel alias (`cname.vercel-dns.com` / `hopper-rho.vercel.app`).

### Step 3: Drain Any Pending Outbox Jobs
Any events persisted into `hopper_job_queue` prior to rollback remain stored in PostgreSQL and are claimed safely via `FOR UPDATE SKIP LOCKED` by Vercel backend workers or `/api/cron/queue-drain`.

### Step 4: Verify Vercel Health & Functionality
```bash
curl -sSf https://hopper-rho.vercel.app/api/health
```

### Step 5: Code Revert (Only If Re-deploying Vercel From `main`)
The latest verified Vercel deployment (`dpl_EyaPgB5NctR68WZsVGEaiwS13riP`) remains live and unmutated on Vercel. If reverting `main` in Git is desired, restore `frontend/package.json` `build`/`dev` scripts (`next build` / `next dev`) and `frontend/tsconfig.json` from the pre-migration commit `9a8321a`.
