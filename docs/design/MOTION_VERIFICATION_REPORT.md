# Hopper Motion — Verification Report

> **Environment:** Linux, Node.js 24.22.1, npm workspaces monorepo.
> **Browser:** Playwright Chromium against the production Next.js build served on `http://127.0.0.1:4173`.
> **Viewports:** desktop `1440×900`, mobile `390×844` (two Playwright projects).
> **Baseline:** `main` after the December 15, 2026 remediation pass.

## 1. Commands run

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run lint` | clean (backend + frontend `tsc --noEmit`) |
| Backend tests | `npm test` | **54 files / 385 tests passed** |
| Frontend tests | `npm run test:frontend` | **7 files / 62 tests passed** |
| Production build | `npm run build` | backend `tsup` + Next.js 16.5 build, 0 errors |
| Browser suite | `npx playwright test` (in `frontend/`) | **105 passed, 1 skipped** (desktop-only skip), 0 failed |
| Environment preflight | `npm run doctor` | 15 passed, 4 warnings (all expected: webhook secret, AI key, API/frontend not running) |
| Migration apply | `npm run migrate` | 21 migrations applied, re-run idempotent |

## 2. Motion-specific assertions

`frontend/e2e/motion.spec.ts`

- Dialog open: body `overflow` becomes `hidden`; on close the previous inline style is restored.
- Dialog Escape: closes, focus returns to the trigger.
- Command palette: opens from the topbar, Escape closes, scroll lock released, focus restored.
- Sidebar: computed `transition-duration` > 0.1 s normally; ≤ 0.001 s under `prefers-reduced-motion: reduce`; collapse does not detach the toggle.
- Dropdown (workspace/account): opens, Escape closes, focus restored.
- Toast: appears, is announced, disappears after its lifetime.
- Native `<dialog>` modal (full-stack flows): body scroll locks while open, restores on close, `native-dialog-enter` animation class applied; `Button` exposes `aria-busy` while loading.
- No console errors during the flows.

`frontend/e2e/marketing.spec.ts`

- H1 opacity settles at `1`; primary CTA visible from the first frame.
- Hero demonstration: `data-demo-state` `running → complete`, runs once, "illustrative" caption visible.
- Pricing reveal completes (heading opacity `1`).
- FAQ: `aria-expanded` toggles by click **and** Enter; labelled region appears.
- Anchor offset: `scroll-margin-top` ≥ 64 px.
- Mobile drawer: opens, Escape closes and unmounts, focus returns to the trigger.
- Reduced motion: content visible, demo already complete, FAQ still operable.

`frontend/e2e/auth.spec.ts`

- Login entrance settles; state `idle`.
- OAuth error (`?error=access_denied`): alert shown, state `error`, retry enabled.
- Authorization exchange: busy label, `disabled`, `aria-busy="true"`, state `exchanging`; failure shows the alert, state `error`, button re-enabled.
- Signup → login navigation keeps the shared screen.
- Reduced motion keeps content visible.

`frontend/e2e/onboarding.spec.ts`

- Tour opens, spotlight follows the target, scroll/resize remeasure, missing target retried.

## 3. Visual evidence

- Screenshots: `frontend/test-results/motion-*.png` (regenerated on each run; `test-results/` is gitignored).
- Marketing and onboarding specs capture per-state screenshots.
- Visual baselines: `frontend/e2e/visual.spec.ts-snapshots/*.png` (the landing baselines were intentionally refreshed after the redesign; other routes unchanged).
- Video is disabled in `playwright.config.ts`. Transitions that a screenshot cannot show (modal exit, drawer, palette) are verified through computed style, DOM state and focus assertions instead of recordings. This is a documented limitation, not a passing claim.

## 4. Reduced-motion matrix

| Surface | Spatial motion removed | Content still usable |
|---|---|---|
| Landing hero/sections | yes (`.seq-enter`, `Reveal` transform) | yes |
| Hero demonstration | yes (renders complete) | yes |
| Mobile drawer | yes (instant mount/unmount) | yes |
| Auth screen | yes | yes |
| App shell / route content | yes | yes |
| Sidebar | yes (transition ≤ 0.001 s) | yes |
| Dialogs/palette | yes (exit removal immediate) | yes, scroll lock and focus intact |
| Charts | yes (no path animation) | yes, values present |
| Toasts | opacity retained | yes |
| Spotlight | yes (no tween) | yes |

## 5. Failures found by this verification and fixed

1. Playwright surfaced that Dialog and CommandPalette never locked body scroll — fixed with `useScrollLock`.
2. Under reduced motion the sidebar still animated its width — fixed in CSS and re-asserted (`≤ 0.001 s`).
3. Collapsed sidebar header overlapped the brand and toggle — fixed by widening the rail and compacting the header.
4. Two test defects (strict-mode alert match against Next's route announcer, and a hydration race in the marketing scroll test) — fixed in the specs; no product change was needed for either.
5. `NativeModal` did not lock background scroll or animate on open — fixed with scroll lock, restore, and `native-dialog-enter`; asserted in `full-stack-flows.spec.ts`.
6. Loading buttons did not expose `aria-busy` — fixed in the shared `Button` primitive.
