# Hopper Motion — Implementation Audit

> **Method:** every state below comes from reading the current source on `main` and a Playwright run against the production build (`http://127.0.0.1:4173`, desktop 1440×900 and mobile 390×844 projects).
> **Baseline:** `main` after the December 26, 2026 remediation pass.
> **Classification key:** ✅ implemented + browser verified · 🟡 implemented, not individually runtime verified · ❌ missing.

A component is only ✅ when a behavioural assertion (state, attribute, focus, computed style) passed in a browser. Class-presence checks do not count.

## 1. Public marketing and authentication

| Component | Source | State | Evidence |
|---|---|---|---|
| Landing entrance + theme toggle | `features/marketing/landing/*`, `ThemeToggle.tsx` | ✅ | `marketing.spec.ts` / `public-routes.spec.ts`: hero settles, theme toggles instantly under reduced motion, no console errors |
| Auth pipeline preview tabs | `features/auth/AuthPipelinePreview.tsx` | ✅ | `auth.spec.ts` / `a11y.spec.ts`: tablist keyboard behaviour, panel switch, no WCAG violations |
| Auth screen states | `features/auth/AuthScreen.tsx` | ✅ | `auth.spec.ts`: redirecting/exchanging/error states, labels, `aria-busy`, reduced motion |
| Login/signup entrance | `features/auth/LoginPage.tsx`, `AuthScreen.tsx` | ✅ | `auth.spec.ts`, `public-routes.spec.ts` |

## 2. Application shell and routes

| Component | Source | State | Evidence |
|---|---|---|---|
| Route content transition | `ui/motion.tsx` (`MotionPage`) | ✅ | `motion.spec.ts`: content remounts per route; shell does not animate |
| Sidebar collapse/expand | `layout/Sidebar.tsx` | ✅ | `motion.spec.ts`: computed transition duration normal vs reduced motion |
| Workspace selector / account menu | `layout/Sidebar.tsx`, `layout/Topbar.tsx` (`MotionDropdown`) | ✅ | `motion.spec.ts`: open, Escape, focus restored |
| Command palette | `ui/CommandPalette.tsx` | ✅ | `motion.spec.ts`: opens, Escape, scroll lock released, focus restored |
| Toasts | `ui/feedback.tsx` | ✅ | `motion.spec.ts`: appears, announces, dismisses |
| Dialogs | `ui/Dialog.tsx`, `ui/NativeModal.tsx` | ✅ | `motion.spec.ts`, `full-stack-flows.spec.ts`: scroll lock, focus trap, Escape, exit presence |
| Overview dashboard | `features/overview/OverviewPage.tsx`, `DashboardWidgets.tsx`, `Chart.tsx` | ✅ | `motion.spec.ts`, `dashboard-transformation-and-tour.spec.ts`, visual baselines: KPI stagger group, day-strip cells, meter fill, chart reveal, no overflow at 320/768/1440 |
| Log viewer | `ui/LogViewer.tsx` | ✅ | `MotionPrimitives.test.ts` + visual `log-viewer` baseline: unique ids via `useId`, inferred-severity labels, evidence flash |
| Execution summary | `ui/ExecutionTimeline.tsx` | ✅ | `MotionPrimitives.test.ts` + `failure-details` baseline: Known/Inferred tags, no invented stage timestamps |
| Repositories / diagnoses / activity / investigations | `features/*` | ✅ | `route-coverage.spec.ts`, `url-state-and-motion.spec.ts`, `a11y.spec.ts` |
| Settings / integrations / feedback / security | `features/*` | ✅ | `dashboard-transformation-and-tour.spec.ts`, `a11y.spec.ts` |
| Onboarding welcome + spotlight tour | `features/onboarding/*` | ✅ | `onboarding.spec.ts`, `tour-chapters.spec.ts`, `motion.spec.ts`: cutout tracks target, scroll/resize remeasure, reduced motion collapses tour motion |

## 3. Motion architecture checks (December 26 pass)

| Check | Result |
|---|---|
| Centralised `MotionConfig` (`reducedMotion="user"`, default spring) | ✅ `frontend/app/providers.tsx` |
| Shared spring presets only (`MOTION_SPRING`), no raw per-component springs | ✅ scanned `src/` — only `motion.tsx` defines presets |
| Single animation library (`motion`) | ✅ `frontend/package.json` |
| CSS timing tokens mirrored in `MOTION_DURATION` and Tailwind config | ✅ `tokens.css`, `motion.tsx`, `tailwind.config.js` |
| Reduced-motion branch in every Motion component | ✅ fixed `HealthHero` meter (added `reduced` guard); other components already branch or rely on `MotionConfig` |
| Exit animations do not block navigation | ✅ `MotionConfig` + `useAnimatedPresence`/`AnimatePresence`; reduced motion skips transforms |
| No continuous background/scroll animations | ✅ scanned `motion.css`/`globals.css` — only finite pulses (`hp-live-ping` removed under reduced motion) |

## 4. Defects found and fixed during this audit

| Defect | Fix |
|---|---|
| `ExecutionTimeline` presented derived stage cards as a recorded timeline and used ambiguous labels (`Pending`, `Completed`, `Duration n/a`). | Renamed to **Pipeline execution summary**, added `data-evidence="known"/"inferred"` tags, honest missing-value copy, and removed all implied timestamps. |
| `LogViewer` used a hardcoded `log-search` id and ERR/WARN tags implied stored severity. | Replaced with `React.useId()`; header and tags now state severity is inferred (`data-severity-source="inferred"`). |
| Light-mode day-strip cells were nearly invisible on white cards. | Added hairline inset ring to zero-value cells. |
| Execution-summary details were clipped to one truncated line at desktop widths. | Switched to a two-line clamp with the full value in `title`. |
| `HealthHero` score meter ignored the reduced-motion branch used by other Motion components. | Added explicit `reduced` transition guard. |
| Motion docs described a removed CSS-only architecture and referenced deleted files. | Rewrote `HOPPER_MOTION_SYSTEM.md`, `HOPPER_DESIGN_SYSTEM.md`, `design.md`, and this report against current source. |

## 5. Remaining limitations (not hidden)

1. `useInViewOnce`, `useAnimatedPresence` and `MOTION_DURATION` are exported shared helpers; current surfaces use CSS entrance classes or `MotionConfig`, so these helpers are not individually runtime-verified.
2. `README`/onboarding docs may still mention earlier motion details outside `docs/design/`.
3. Transitions that a screenshot cannot show (modal exit, drawer, palette) are verified through computed style, DOM state and focus assertions; video is disabled in `playwright.config.ts`.

## 6. Verdict

Every interactive surface uses the shared Motion/CSS system with reduced-motion handling. Classifications above reflect the current browser-verified suite on December 26, 2026.
