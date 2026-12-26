# 06 — Frontend Developer Guide

The Hopper frontend is a **Next.js 16.5 (App Router) + React 19 + Tailwind CSS** application using **TanStack Query v5** for server state and **Zustand v5** strictly for UI preferences.

---

## 1. Entry Points, Routing & Providers

- **Root HTML Shell:** [`frontend/app/layout.tsx`](../../frontend/app/layout.tsx)
  - Self-hosts `Inter-latin.woff2` and `JetBrainsMono-latin.woff2` via `next/font/local` (eliminating external Google Fonts runtime fetches).
  - Injects a tiny synchronous theme bootstrap script reading `localStorage.getItem('hopper.ui')` so dark/light mode resolves without flash.
- **Global React Contexts:** [`frontend/app/providers.tsx`](../../frontend/app/providers.tsx)
  - Wraps the app in `<QueryClientProvider>`, `<AppRuntimeEffects />` (calls `useSessionBootstrap()` + `useThemeApplication()`), and `<ToastProvider>`.
- **Authenticated Workspace Layout:** [`frontend/app/app/layout.tsx`](../../frontend/app/app/layout.tsx)
  - Composes `<RequireAuth>` -> `<WorkspaceProvider>` -> `<AppShell>`.
- **Canonical Route Registry:** [`frontend/src/lib/routes.ts`](../../frontend/src/lib/routes.ts)
  - Always import URL constants from `ROUTES` (`/app/overview`, `/app/investigations`, `/app/repositories`, `/app/trends`, `/app/activity`, `/app/diagnoses`, `/app/integrations`, `/app/settings/*`, `/dashboard/feedback`, `/admin/feedback`) rather than hardcoding paths.

---

## 2. State Ownership Boundaries

| State Kind | Owner | Where It Lives | Important Rules |
|---|---|---|---|
| **Server Data** | TanStack Query v5 | `frontend/src/api/hooks.ts` | Default `staleTime: 15_000`; retries disabled on `400/401/403/404/409/413/429`. Always validate payloads against `frontend/src/api/schema.ts`. |
| **Authentication Session** | `useSessionStore` + HttpOnly Cookies | `frontend/src/features/auth/useSession.ts` | Browser persistence relies on HttpOnly backend cookies (`credentials: 'include'`). Never store JWTs in `localStorage`. `RequireAuth` is UX-only; backend enforces real authorization. |
| **Active Workspace** | `WorkspaceProvider` + `useUiStore` | `frontend/src/features/workspace/WorkspaceProvider.tsx` | `selectedWorkspaceId` is validated against verified workspace memberships (`isVerifiedWorkspaceId`); rejected switches revert via `recoverWorkspaceAfterSwitchFailure`. |
| **UI Preferences** | Zustand `useUiStore` | `frontend/src/store/useAppStore.ts` | Theme preference, sidebar collapse, quick-start strip dismissal, selected workspace ID. |

---

## 3. Centralized Data Fetching & GitHub Sync Pattern

All HTTP requests go through `request()` in [`frontend/src/api/client.ts`](../../frontend/src/api/client.ts):
- Reads API base URL via `getApiBaseUrl()` (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_API_BASE_URL`, or empty string for same-origin `/api/*` rewrites).
- Parses responses against a strict **Zod schema** and throws typed `ApiError(message, status, code)`.
- Attaches `credentials: 'include'` and optional in-memory bearer token.

### GitHub Synchronization Hooks (`frontend/src/api/hooks.ts`)
Any component that triggers or observes a workspace GitHub sync **must** reuse the centralized helpers rather than writing custom mutation handlers:
- `useSyncGitHubMutation(workspaceId)` — Calls `api.syncGitHub({ workspaceId })` and invalidates `queryKeys.syncStatus(workspaceId)` + workspace queries on success.
- `classifySyncError(error)` — Maps `SYNC_REAUTH_REQUIRED` / `401` to `'reauth_required'`, `SYNC_ALREADY_ACTIVE` to `'already_active'`, and unknown failures to `'failed'`.
- `useOnSyncComplete(status, onComplete)` — Fires your side-effect cleanly on the transition into `'completed'` so tables/badges refresh once sync finishes.

Consumers already wired to these shared helpers:
- [`Topbar.tsx`](../../frontend/src/components/layout/Topbar.tsx)
- [`QuickStartStrip.tsx`](../../frontend/src/components/layout/QuickStartStrip.tsx)
- [`OverviewPage.tsx`](../../frontend/src/features/overview/OverviewPage.tsx)
- [`RepositoriesPage.tsx`](../../frontend/src/features/repositories/RepositoriesPage.tsx)
- [`RepositoryDetailPage.tsx`](../../frontend/src/features/repositories/RepositoryDetailPage.tsx)

---

## 4. Design System & Tactile Motion

- **Palette & Tokens:** [`frontend/src/styles/tokens.css`](../../frontend/src/styles/tokens.css) unifies Light and Dark themes on an Obsidian/Zinc + Emerald palette (`#09090B` / `#FAFAFA` canvases, `#10B981` / `#047857` emerald accents, dark `#0C0D11` / `#0E1015` code/terminal wells).
- **Hybrid `motion/react` + CSS Tactile Motion:** Layout transitions, dialogs, toasts, command palette, drawer reveals, SVG chart draws, and active pill indicators use open-source `motion/react` (`MotionConfig reducedMotion="user"` in `providers.tsx`, spring presets in `motion.tsx` and `MotionPrimitives.tsx`), paired with lightweight GPU-composited pointer-origin click pulses and micro-press states (`frontend/src/styles/motion.css`), all respecting `prefers-reduced-motion`.
- **Responsive Cards & Stagger:** Shared `Card` and `MetricCard` include `min-w-0` so wide tables, filter rows, and forms stay inside their grid track; keep wrapper elements `min-w-0` too. For card-grid entrances, reuse `MotionStaggerGroup`/`MotionStaggerItem` from `components/ui/motion.tsx` (they render plain `div`s under reduced motion); do not add another animation library.
- **Guided Tour & Settings Navigation:** `TourSpotlightOverlay.tsx` keeps a fixed header/progress, scrollable step body, and two-row footer (Exit · Chapters · Skip chapter above Previous · Next), with a full-card scrollable chapter sheet that restores focus on Escape; `WelcomeModal.tsx` previews the real 7-chapter path from `TOUR_DEFINITIONS`. `SettingsLayout.tsx` uses one ordered `SlidingPillGroup` segmented control inside `data-testid="settings-tabs-scroller"` (`overflow-x-auto`), keeping links on one row and scrolling the active link into view. Preserve all existing `tour-*` test IDs, keyboard behavior, and reduced-motion fades.
- **Data Integrity & Honest Telemetry (`fcfe71b`):** Overview metrics (`dashboard-data.ts`) explicitly distinguish `loading`, `empty`, `complete`, `sampled`, `partial`, and `unavailable` states via `deriveDataState()`; failed repository fetches are marked unavailable rather than zero-filled; diagnosis rates match by `failureId` (`computeDiagnosedRate()`); `ExecutionTimeline.tsx` labels derived pipeline stages as inferred rather than recorded events; `LogViewer.tsx` generates unique IDs and labels inferred severity. Semantic design tokens live solely in `tokens.css`.
- **Rule of Thumb for Every Component:** Handle loading (skeletons), empty (`EmptyState`), error, and mobile (`390px`) layouts explicitly without `dangerouslySetInnerHTML` or external image CDNs.
