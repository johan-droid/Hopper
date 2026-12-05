# Hopper — Wrangler Configuration Notes (Phase 4)

> **File:** `wrangler.jsonc` (repository root)  
> **Wrangler Version:** `4.171.0`  
> **Compatibility Date:** `2026-12-01` (`compatibility_flags: ["nodejs_compat"]`)

## Design Choices

1. **Unified Origin (`main` + `assets`):**
   - `main: "backend/src/worker.ts"` serves all `/api/*` and `/auth` routes (`run_worker_first: ["/api/*", "/auth"]`).
   - `assets.directory: "frontend/dist"` serves static Vite assets directly at the edge with `"not_found_handling": "single-page-application"` so client-side `/app/*`, `/login`, and `/signup` routes resolve cleanly.
2. **Non-Secret Defaults vs Secret Hygiene:**
   - Only non-secret runtime flags live under `"vars"`. Secrets (`DATABASE_URL`, `JWT_SECRET`, `GITHUB_APP_*`, `GROQ_API_KEY`, `NVIDIA_NIM_API_KEY`, `STRIPE_*`, `CRON_SECRET`) are supplied via `.dev.vars` locally and `wrangler secret put` in Cloudflare environments.
3. **Hyperdrive & Queues Provisioning:**
   - Unauthenticated Cloudflare CLI prevents minting real Hyperdrive or Queue IDs during offline engineering, so placeholder IDs are intentionally commented in `wrangler.jsonc` rather than fabricated. Once authenticated, uncomment `hyperdrive` and `queues` and plug in real Cloudflare IDs (`wrangler hyperdrive create` / `wrangler queues create`).
   - Meanwhile, the Worker code supports `env.HYPERDRIVE` and `env.CI_EVENTS_QUEUE` seamlessly when present and falls back cleanly to `DATABASE_URL` + PostgreSQL outbox + Cron Trigger `scheduled()`.
4. **Gitignore Protection:**
   - `.wrangler/`, `.dev.vars`, `.dev.vars.*` (except `.dev.vars.example`), `frontend/dist/`, and `backend/dist/` are git-ignored.
