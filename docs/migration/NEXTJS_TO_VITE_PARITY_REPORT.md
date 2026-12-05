# Hopper — Next.js to Vite Parity Audit Report (Task 2)

> **Audit Scope:** Original Next.js 16 App Router (`frontend/app/`) vs Migrated Vite 5 SPA (`frontend/index.html`, `frontend/vite.config.ts`, `frontend/src/app/App.tsx`, `wrangler.jsonc`)  
> **Audited:** December 5, 2026

---

## 1. Feature-by-Feature Comparison

| Next.js Capability | Pre-Migration Usage in `frontend/` | Post-Migration Vite + Cloudflare Status | Notes / Evidence |
|---|---|---|---|
| **SSR / Server Components** | None (`'use client'` on every route page in `frontend/app/**/page.tsx`; `app/layout.tsx` rendered static HTML wrapper) | **Client SPA (`index.html` + React 19)** | Behavioral equivalent for authenticated app shell; `/` renders client-hydrated hero instead of SSR pre-rendered `<h1>` markup |
| **API Routes (`app/api/*`)** | None in `frontend/` (`next.config.mjs` proxied `/api/:path*` to Express) | **Preserved** (`vite.config.ts` proxy in dev/preview; `run_worker_first: ["/api/*", "/auth"]` in Cloudflare) | Verified in Playwright & `wrangler dev` |
| **Next.js Middleware** | None (`frontend/middleware.ts` did not exist) | **Preserved** (none existed; API auth & RBAC remain server-side in Express) | Checked directory tree |
| **OAuth Callbacks & Redirects** | `/login`, `/signup`, `/login/callback`, `/auth`, `/app` -> `/app/overview`, `/app/settings` -> `/app/settings/general` | **Full Parity** in `App.tsx` + `worker.ts` (`/auth?code|error` forwarded to Express; `/auth?token=` renders SPA and ignores token) | Verified by Playwright `auth.spec.ts` + `public-routes.spec.ts` |
| **Rewrites & Security Headers** | `frontend/vercel.json` CSP/OWASP headers + `next.config.mjs` `/api` rewrite | **Full Parity** via `frontend/public/_headers` + `vite.config.ts` `/api` proxy | Verified `_headers` active in `wrangler dev` (`X-Frame-Options: DENY`, `Content-Security-Policy` on `/` and `/app/overview`) |
| **`next/image` & `next/script`** | **Unused** (zero occurrences in `frontend/`) | **N/A** | Verified via codebase search |
| **Fonts & Typography** | `next/font/local` (`Inter-latin.woff2`, `JetBrainsMono-latin.woff2` -> `--font-sans`, `--font-mono`) | **Full Parity** via `@font-face` in `frontend/src/styles/globals.css` | Visual regression screenshots (`visual.spec.ts`) pass with `0` baseline updates needed |
| **Metadata (`<title>`, favicon)** | Static `Metadata` in `app/layout.tsx` (no `generateMetadata` on dynamic routes) | **Full Parity** in `frontend/index.html` | Verified title, meta description, `/favicon.svg`, `/favicon.ico` |
| **Dynamic Routing** | `/app/repositories/[repositoryId]`, `/app/failures/[failureId]`, `/app/investigations/[signatureId]` | **Full Parity** via `react-router-dom` v7 routes in `App.tsx` | All 59 Playwright scenarios pass |
| **Environment Variables** | `NEXT_PUBLIC_*` and `VITE_*` | **Full Parity** (`envPrefix: ['VITE_', 'NEXT_PUBLIC_']` in `vite.config.ts`, guarded `getEnvVar()` in `supabase.ts`, no bare `process.env` crash in browser) | Verified clean browser render across all Playwright routes |

---

## 2. Residual Non-Blocking Cleanup Note
`frontend/app/`, `frontend/next.config.mjs`, `frontend/src/lib/router-compat.tsx`, and `"next"` in `frontend/package.json` are intentionally retained during staging readiness for instant Vercel rollback safety; Vite ignores `frontend/app/` completely during production builds (`frontend/dist`).
