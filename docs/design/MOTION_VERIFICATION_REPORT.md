# Hopper Motion — Verification Report

> **Environment:** Linux, npm workspaces monorepo, Node.js per repository `.nvmrc`/engine `>=22`.
> **Browser:** Playwright Chromium against the production Next.js build (`next build` + `next start`) on `http://127.0.0.1:4173`.
> **Viewports:** desktop `1440×900`, mobile `390×844` (two Playwright projects).
> **Baseline:** `main` after the December 26, 2026 remediation pass.

## 1. Commands run

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run lint` | ok — backend 4.5s, frontend 1.7s |
| Backend tests | `npm test` | **69 files / 546 tests passed** |
| Frontend unit tests | `npm run test:frontend` | **17 files / 140 tests passed** |
| Production build | `npm run build` | backend 9.3s + frontend 18.3s, ok |
| Browser suite | `npx playwright test` in `frontend/` | **219 passed, 13 skipped, 0 failed** (2.6m) |
| Visual regression | `npx playwright test e2e/visual.spec.ts` | 14 passed, 6 skipped (desktop-only skips) |

Not run in this pass (require local DB/infra or live services): `npm run doctor`, `npm run migrate`, `npm --prefix backend run lifecycle`. No backend files were modified.

## 2. Motion-specific assertions

`frontend/e2e/motion.spec.ts`

- Dialog open: body `overflow` hidden; close restores previous inline style.
- Dialog Escape: closes, focus returns to the trigger.
- Command palette: opens from the topbar, Escape closes, scroll lock released, focus restored.
- Sidebar: transition duration normal vs reduced motion (`≤ 0.001 s` when reduced); collapse keeps the toggle attached.
- Dropdowns (workspace/account): open, Escape closes, focus restored.
- Toast: appears, is announced, dismisses.
- Reduced-motion pass across overlays and navigation.

`frontend/e2e/dashboard-transformation-and-tour.spec.ts`

- Core authenticated routes render without horizontal overflow at 1440, 768 and 320 widths; no console errors, page errors or hydration mismatches.
- Dashboard surface cards stay inside mobile/tablet viewports.

`frontend/e2e/onboarding.spec.ts`, `tour-chapters.spec.ts`

- Welcome modal, 26-step tour across 7 chapters, chapter navigation, checkpoint, completion.
- Spotlight follows targets, remeasures on scroll/resize, missing target fallback, reduced motion collapses tour animation.
- Mobile tour bottom sheet has no horizontal overflow.

`frontend/e2e/a11y.spec.ts` (axe-core WCAG 2.0/2.1/2.2 A/AA)

- Login page, overview, settings, command palette focus trap, and remaining authenticated routes report zero violations.

`frontend/src/components/ui/MotionPrimitives.test.ts`

- `TactileButton` (`hp-press`, `aria-busy`, loading), `ClickPulseOverlay`, `SlidingPillGroup`, `motion.css` reduced-motion override.
- `ExecutionTimeline` summary semantics (known vs inferred, missing diagnosis/duration/exit code, successful runs).
- `LogViewer` unique ids per instance, empty state, inferred severity, large-log windowing label.

## 3. Visual evidence

Committed baselines in `frontend/e2e/visual.spec.ts-snapshots/`:

- `landing`, `login`, `not-found` (desktop + mobile)
- `dashboard-dark` (desktop + mobile)
- `dashboard-light` (desktop)
- `repository`, `activity`, `failure-details`, `log-viewer`, `onboarding-overlay` (desktop)

Authenticated captures use deterministic fixtures (`frontend/e2e/support/app-mocks.ts`), a pinned clock (`page.clock.setFixedTime('2026-12-15T12:00:00Z')`), and `reducedMotion: 'reduce'`; `playwright.config.ts` disables animations and hides carets for comparisons.

During this pass the rendered baselines were inspected. Real defects found and fixed:

1. Repository-detail filter selects truncated labels ("Last 30 c", "All branche") — widened.
2. Light-mode day-strip cells were nearly invisible — added hairline ring to zero-value cells.
3. Execution-summary stage detail clipped to one ellipsized line — two-line clamp.
4. KPI hint pluralisation ("1 of 1 failures have", "1 stored diagnoses", "1 active of 1 repositories") — corrected.

Video is disabled in `playwright.config.ts`; transitions a screenshot cannot show are verified through computed style, DOM state and focus assertions.

## 4. Reduced-motion matrix

| Surface | Spatial motion removed | Content still usable |
|---|---|---|
| Landing hero/sections | yes (`.hp-enter`, `.seq-enter`, view transition) | yes |
| Auth screen | yes | yes |
| App shell / route content | yes (`MotionConfig` + `MotionPage`) | yes |
| Sidebar | yes (transition ≤ 0.001 s) | yes |
| Dialogs/palette | yes (instant/opacity-only) | yes, scroll lock and focus intact |
| Charts / dashboard meter | yes (no initial transform) | yes, values present |
| Execution summary cards | yes (plain render) | yes |
| Toasts | opacity retained | yes |
| Tour spotlight | yes (no tween/pulse) | yes |

## 5. Failures found by verification and fixed

1. Visual inspection of newly added authenticated baselines surfaced the four layout/copy defects listed in §3; all were fixed and baselines regenerated before the final full Playwright run.
2. Repeated full runs under 6-worker load exposed intermittent failures in three onboarding/tour tests that clicked `Next` in a tight loop while the tour panel was still animating or navigating. Those loops now wait for each step counter/URL to settle and for finite panel animations to finish (`settleTourPanel`). No assertions were weakened and the final full run passed: `219 passed, 13 skipped`, zero axe-core violations.
3. The existing repository-wide `onboarding`/`tour-chapters` tests passed in isolation and after the wait hardening.
