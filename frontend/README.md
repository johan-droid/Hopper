# Hopper Frontend

Production web dashboard and public landing experience for **Hopper**.

## Tech Stack

- **Framework:** Next.js 16.5 (App Router) + React 19 + TypeScript
- **Styling:** Tailwind CSS (unified Obsidian / Light + Emerald design tokens in `src/styles/globals.css`, `src/styles/tokens.css`, `src/styles/motion.css`, and `src/features/marketing/landing/landing-theme.css`)
- **Data Fetching & Cache:** TanStack Query v5 + Zod boundary validation (`src/api/`)
- **State Management:** Zustand (`src/store/useAppStore.ts`)
- **Icons:** Lucide React

## Local Development

Run from the repository root (`npm run dev`) or run only the frontend workspace:

```bash
npm --prefix frontend run dev
```

Next.js runs on `http://localhost:3000` when launched standalone (or alongside the backend on port `3001`/`3000` via `npm run dev` from the root; `next.config.mjs` proxies `/api/*` using `VITE_API_URL` or `http://127.0.0.1:3000`).

## Verification

```bash
# Typecheck
npm --prefix frontend run lint

# Unit tests (Vitest)
npm --prefix frontend run test

# Production build
npm --prefix frontend run build

# End-to-end tests (Playwright against production Next build)
npm --prefix frontend run test:e2e
```

## Production Deployment

Multi-service routing (`backend` container + `frontend` Next.js) is configured in the repository-root [`vercel.json`](../vercel.json). Response security headers (CSP, `X-Frame-Options`, HSTS) live in [`next.config.mjs`](next.config.mjs). See [`docs/deployment/VERCEL_DEPLOYMENT_RUNBOOK.md`](../docs/deployment/VERCEL_DEPLOYMENT_RUNBOOK.md).
