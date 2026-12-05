# Hopper — Remaining Blockers & Pre-Staging Prerequisites

> **Updated:** December 5, 2026

## Active Blockers Preventing Remote Staging Execution

1. **BLOCKER-CF-01 — Cloudflare CLI / API Authentication Unavailable**
   - **Observed State:** `~/.config/.wrangler/config/default.toml` holds an expired OAuth token (`2026-08-13T21:41:29.282Z`), non-interactive `wrangler` login prompts for browser OAuth (`https://dash.cloudflare.com/oauth2/auth`), and `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` are unset.
   - **Safe Remediation (Do Not Paste Secrets Into Chat):**
     - Local workstation: run `npx wrangler login` and verify with `npx wrangler whoami`.
     - CI / non-interactive shell: `export CLOUDFLARE_API_TOKEN="<token>"` and `export CLOUDFLARE_ACCOUNT_ID="<account-id>"` (Workers Scripts Edit, Workers Routes, Account Settings, Hyperdrive Read/Write; add Queues Edit only on Workers Paid plan).

2. **BLOCKER-CF-02 — Remote Cloudflare Account Resource Inspection & Provisioning**
   - Blocked by `BLOCKER-CF-01`: Account ID, `workers.dev` subdomain, zones, Hyperdrive ID (`wrangler hyperdrive create hopper-postgres-staging`), and optional Cloudflare Queues (`wrangler queues create` — verify Workers Paid plan first).

3. **BLOCKER-CF-03 — Staging External Credentials Isolation**
   - Production Vercel secrets must not be blindly copied onto public staging origins without separate GitHub App webhook URLs/OAuth callback URLs (`https://hopper-staging.<subdomain>.workers.dev/api/auth/github/callback`) and separate staging database/Supabase project (recommended) so staging tests do not pollute production data.

4. **BLOCKER-VERCEL-01 — Vercel Preview Comparison Gated by Vercel Authentication**
   - Live HTTP check against `https://hopper-rho.vercel.app` returned `HTTP 302` (`Protected by Vercel Authentication`), preventing unauthenticated runtime body comparison without bypassing deployment protection.
