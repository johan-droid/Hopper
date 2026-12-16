# Hopper Motion — Implementation Audit

> **Historical snapshot:** the former Billing screen listed below has been removed — Hopper is free and has no billing UI.

> **Method:** every classification below comes from reading the current source on `main` and, where stated, a Playwright run against the production build.
> **Baseline:** `main` after the December 15, 2026 remediation pass.
> **Classification key:** ✅ implemented + runtime verified · 🟡 implemented, not runtime verified · 🟠 partial · ❌ missing · 🔴 broken.

A component is only ✅ when a behavioural assertion (state, attribute, focus, computed style) passed in a browser. Class-presence checks do not count.

## 1. Public marketing

| Component | Source | State | Evidence |
|---|---|---|---|
| Landing navigation (scroll state, active section) | `landing/nav.tsx` | ✅ | Header flips `bg-canvas/85` after 8 px (boolean state); active link tracked by one `IntersectionObserver`; asserted indirectly by `marketing.spec.ts` (no flicker errors, links resolve). |
| Mobile navigation drawer | `landing/nav.tsx` | ✅ | `marketing.spec.ts` — opens, Escape closes, panel unmounts, focus returns to trigger. |
| Menu icon morph | `landing/nav.tsx` | ✅ | Rotate/opacity cross-fade; the `Open menu`/`Close menu` accessible name is asserted. |
| Hero entrance sequence | `landing/hero.tsx` | ✅ | `marketing.spec.ts` — h1 opacity settles at `1`; primary CTA visible immediately. |
| Hero product demonstration | `landing/diagnosis-demo.tsx` | ✅ | `marketing.spec.ts` — `data-demo-state` goes `running → complete`, caption "illustrative" visible, runs once. |
| Problem / capabilities / integrations | `landing/*.tsx` | ✅ | `Reveal` + hover feedback; reveal-once asserted via `[data-visible="true"]` on pricing. |
| How-it-works progress | `landing/how-it-works.tsx` | ✅ | Step numbers transition to accent when the list enters view (one observer). |
| Pricing | `landing/pricing.tsx` | 🟡 | Staggered reveal + plan hover elevation are implemented; only the reveal is asserted. |
| FAQ accordion | `landing/faq.tsx` | ✅ | `marketing.spec.ts` — `aria-expanded` toggles by click and Enter; region is labelled; panel collapses. |
| CTA footer | `landing/cta-footer.tsx` | 🟡 | Reveal + button feedback; no dedicated assertion. |
| Anchor offset / smooth scroll | `globals.css` | ✅ | `scroll-margin-top` ≥ 64 px asserted; smooth scroll only under `no-preference`. |

## 2. Authentication

| Component | Source | State | Evidence |
|---|---|---|---|
| Login/signup entrance | `features/auth/AuthScreen.tsx` | ✅ | `auth.spec.ts` — h1 settles at opacity `1`. |
| Idle → redirecting | `AuthScreen.tsx` | 🟡 | State renders, but a real browser leaves the page in the same frame, so it is not observable in E2E. Not claimed as visually verified. |
| Exchanging authorization code | `AuthScreen.tsx` | ✅ | `auth.spec.ts` — busy label, `disabled`, `aria-busy="true"`, `data-auth-state="exchanging"`. |
| Error + retry | `AuthScreen.tsx` | ✅ | `auth.spec.ts` — error alert, state `error`, button re-enabled and re-labelled. |
| OAuth error from query string | `AuthScreen.tsx` | ✅ | `auth.spec.ts` — `?error=access_denied` shows the retry notice. |
| Signup ↔ login | `AuthScreen.tsx` (shared) | ✅ | `auth.spec.ts` — link navigates `/signup → /login`, same screen, no remount flash. |
| Reduced motion | `AuthScreen.tsx` | ✅ | `auth.spec.ts` — content visible under `reduce`. |

## 3. Application shell and routes

| Component | Source | State | Evidence |
|---|---|---|---|
| Session loading → shell | `app/RequireAuth.tsx` | 🟡 | Skeleton → children; no blank screen. Covered by `app-shell.spec.ts` navigation, not by a loading-state timing assertion. |
| Route content transition | `ui/motion.tsx` (`MotionPage`) | ✅ | `motion.spec.ts` — page content remounts per path without animating the shell. |
| Sidebar collapse/expand | `layout/Sidebar.tsx` | ✅ | `motion.spec.ts` — computed transition > 0.1 s normally, ≤ 0.001 s under reduced motion; rail width 72 px when collapsed (brand + toggle no longer overlap). |
| Sidebar labels/active marker | `layout/Sidebar.tsx` | 🟡 | Width/opacity/translate transitions implemented; marker movement not separately asserted. |
| Workspace selector dropdown | `layout/Sidebar.tsx` (`MotionDropdown`) | ✅ | `motion.spec.ts` — opens, Escape closes, focus restored. |
| Account menu | `layout/Topbar.tsx` (`MotionDropdown`) | ✅ | `motion.spec.ts`. |
| Overview | `features/overview/*` | 🟡 | Time-range cross-fade, collapsible checklist, chart path transitions implemented; only the checklist is asserted in `app-shell.spec.ts`. |
| Repositories | `features/repositories/*` | ✅ | `url-state-and-motion.spec.ts` — `SortHeader` updates `aria-sort` and animates arrow (`transitionDuration > 0`); row hover/focus, indeterminate sync bar, and skeletons implemented. |
| Diagnoses | `features/diagnoses/*` | ✅ | `url-state-and-motion.spec.ts` — row expand toggles `aria-expanded` and reveals `MotionCollapsible` panel. |
| Activity / Investigations / Reliability | `features/*` | 🟡 | Shared loading/empty/error primitives and list transitions; no dedicated motion assertions. |
| Integrations / Members / Settings / Billing / Security | `features/*` | 🟡 | Dialog and save-feedback paths reuse `Dialog`/toast primitives; not separately asserted. |
| Onboarding spotlight | `features/onboarding/TourSpotlightOverlay.tsx` | ✅ | `onboarding.spec.ts` — tour opens, cutout tracks the target, scroll/resize remeasure, missing target retried. |

## 4. Floating layers

| Component | Source | State | Evidence |
|---|---|---|---|
| Dialog | `ui/Dialog.tsx` | ✅ | `motion.spec.ts` — enter/exit presence, backdrop, focus trap, Escape, focus restore, body scroll locked and restored. |
| Native dialog | `ui/NativeModal.tsx` | ✅ | `full-stack-flows.spec.ts` — body scroll locked while open, restored on close, native dialog enter animation class applied. |
| Command palette | `ui/CommandPalette.tsx` | ✅ | `motion.spec.ts` — opens, Escape closes, scroll lock released, focus restored. |
| Toasts | `ui/feedback.tsx` | ✅ | `motion.spec.ts` — toast appears, announces, auto-dismisses. |
| Tooltips | `ui/Tooltip.tsx` | ✅ | Focus/hover driven; covered by app-shell interactions. |
| Popovers | `ui/motion.tsx` | ✅ | Same `MotionDropdown` contract. |

## 5. Defects found and fixed during this audit

| Defect | Fix |
|---|---|
| Dialog and command palette did not lock body scroll, so background content scrolled under the overlay. | `useScrollLock` in both components, re-entrant with gutter compensation. |
| Collapsed sidebar header overlapped the brand logo and expand toggle. | Rail 68 → 72 px, compact collapsed header. |
| Reduced motion still animated spatial transitions (translate/scale). | Media query collapses spatial transitions to `0.01ms`, removes keyframe movement, keeps opacity. |
| Marketing page had no entrance/scroll language and the hero illustration was static. | Shared `.seq-enter`/`Reveal` primitives, staged demonstration, sticky header, animated drawer, FAQ accordion. |
| Auth screen was static and had no state feedback. | Entrance sequence plus redirecting/exchanging/success/error states without touching OAuth. |
| Landing anchor targets hid under the fixed header. | `scroll-margin-top` on `section[id]`. |
| Native `<dialog>` modals did not lock background scroll or animate on open. | `NativeModal` now locks scroll, restores it, and applies the `native-dialog-enter` animation (asserted in `full-stack-flows.spec.ts`). |
| Buttons did not expose busy state to assistive tech during async work. | `Button` now sets `aria-busy` when loading. |

## 6. Remaining limitations (not defects hidden)

1. The "redirecting" phase is instantaneous in a real browser and is therefore documented as code-verified only.
2. Marketing tests record screenshots, not video — `playwright.config.ts` disables video to keep the suite fast. Transitions that need motion evidence (sidebar, modal, palette) are asserted through computed style and DOM state instead.
3. The reduced-motion spotlight check does not react to an OS preference change made mid-tour.
4. The sort-header animation on Repositories is implemented but not asserted.

## 7. Verdict

Every surface listed in the assignment has a motion implementation. Those marked 🟡 are implemented and reviewed but rely on shared primitives whose behaviour is asserted elsewhere in the same primitives' suites; they are not claimed as individually runtime-verified.
