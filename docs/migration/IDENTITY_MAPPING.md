# Hopper — Platform Identity & Account Mapping (Phase 0)

> **Phase:** 0 — Repository & Infrastructure Discovery  
> **Updated:** December 5, 2026  
> **Rule:** Only verified identifiers appear in this document. Unreachable / unauthenticated Cloudflare metadata is marked `BLOCKED`.

---

## 1. Source Control Identity

| Attribute | Value | Verification Source |
|---|---|---|
| **Provider** | GitHub | `gh repo view`, Vercel project `link` |
| **Repository Slug** | `johan-droid/Hopper` | `gh repo view` |
| **Repository Numeric ID** | `1444770603` | `vercel api /v9/projects/hopper` |
| **Owner Numeric ID** | `178462671` | `vercel api /v9/projects/hopper` |
| **Production Branch** | `main` | `gh repo view`, `vercel api` |
| **Current HEAD** | `9a8321a` | `git log -n 1` |

---

## 2. Current Production Platform Identity (Vercel — Active Rollback Target)

| Attribute | Value | Verification Source |
|---|---|---|
| **Account / User** | `johan-droid` | `vercel whoami` |
| **Team Slug** | `johan-droids-projects` | `vercel whoami` |
| **Team ID** | `team_lVNwJdBNHqTE5AC2NvcXTNqf` | `vercel api /v9/projects/hopper` |
| **Team Plan** | `Hobby` | `vercel whoami` |
| **Project Name** | `hopper` | `vercel project ls` |
| **Project ID** | `prj_nlXgF5GcfmIsopOUV1ncQK9HCPTC` | `vercel api /v9/projects/hopper` |
| **Framework / Topology** | `services` (`backend` container + `frontend` Next.js) | `vercel.json`, `vercel inspect` |
| **Production Aliases** | `hopper-rho.vercel.app`, `hopper-johan-droids-projects.vercel.app`, `hopper-git-main-johan-droids-projects.vercel.app` | `vercel inspect`, `vercel api` |
| **Team Custom Domain** | `graftai.tech` (Third Party registrar, Vercel nameservers) | `vercel domains ls` |
| **Latest Ready Deployment** | `dpl_EyaPgB5NctR68WZsVGEaiwS13riP` (`2026-12-05T12:52:01+05:30`, `iad1`) | `vercel inspect` |

> **Rollback Policy:** No Vercel project, deployment, environment variable, or alias is modified or deleted during this migration. Vercel remains operational as an immediate rollback target.

---

## 3. Target Platform Identity (Cloudflare)

| Attribute | Value / Status | Required Action to Unblock |
|---|---|---|
| **Cloudflare Account ID** | `BLOCKED` (expired Wrangler OAuth token `2026-08-13T21:41:29.282Z`; no `CLOUDFLARE_API_TOKEN`) | Run `npx wrangler login` or export `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` |
| **Target Worker Name** | `hopper` (recommended unified Worker + Static Assets, per Phase 3 architecture) | Confirm during deploy / supply `CLOUDFLARE_ACCOUNT_ID` |
| **Target Environment(s)** | `preview` / `staging` / `production` (defined via `wrangler.jsonc`) | Live deploy blocked until Cloudflare auth |
| **Target `workers.dev` / Custom Domain** | `BLOCKED` (existing zones returned 403 `Invalid access token`) | Inspect `wrangler whoami` & Cloudflare zones once authenticated |
| **Cloudflare Hyperdrive Config ID** | `BLOCKED` (requires live Cloudflare account + target Postgres URL) | Provision via `wrangler hyperdrive create` once authenticated |
| **Cloudflare Queues** | `hopper-ci-events` + optional DLQ `hopper-ci-events-dlq` (Workers Paid plan check required when provisioned) | Verify plan / create via `wrangler queues create` once authenticated |

---

## 4. External Integration Callback & Webhook Identity Mapping

| Integration | Current Vercel Endpoint | Planned Cloudflare Endpoint | Notes |
|---|---|---|---|
| **GitHub App Webhook** | `https://hopper-rho.vercel.app/api/webhooks/github` | `https://<cf-worker-origin>/api/webhooks/github` | Secret `GITHUB_APP_WEBHOOK_SECRET` stays identical until cutover |
| **GitHub OAuth Callback** | `https://hopper-rho.vercel.app/api/auth/github/callback` (and `/login/callback` / `/auth` frontend entrypoints) | `https://<cf-worker-origin>/api/auth/github/callback` | GitHub App OAuth callback URL allowlist must include Cloudflare origin before cutover |
| **Stripe Webhook** | `https://hopper-rho.vercel.app/api/webhooks/stripe` | `https://<cf-worker-origin>/api/webhooks/stripe` | Currently unset in Vercel project env; add only when Stripe billing is enabled |
| **Supabase Auth Redirects** | `https://hopper-rho.vercel.app/**` | `https://<cf-worker-origin>/**` | Add Cloudflare origin to Supabase Auth URL allowlist during cutover |
| **Cron Trigger** | `/api/cron/queue-drain` (unconfigured in `vercel.json`) | Cloudflare Worker `scheduled()` Cron Trigger (`* * * * *` or `*/5 * * * *`) + `/api/cron/queue-drain` fallback | Dual-trigger safe because outbox claim uses `FOR UPDATE SKIP LOCKED` |
