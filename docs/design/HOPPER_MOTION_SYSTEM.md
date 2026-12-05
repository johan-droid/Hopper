# Hopper Motion System

> **Scope:** Every user-facing surface — public marketing, authentication, and the authenticated application.
> **Source of truth:** `frontend/src/components/ui/motion.tsx` and the token block in `frontend/src/styles/globals.css`.
> **Last verified:** December 5, 2026 (`npm run lint`, `npm run build`, `npx playwright test`).

Hopper uses one motion layer: CSS transitions/keyframes driven by React state. There is no animation library, no Framer Motion, no GSAP, and no second token set. `tailwind.config.js` maps the CSS custom properties to utility classes so components never hard-code a duration.

---

## 1. Tokens

Defined once in `frontend/src/styles/globals.css` and mirrored in `tailwind.config.js`.

| Token | Value | Used for |
|---|---:|---|
| `--motion-instant` | 100 ms | Hover/press feedback, colour ticks |
| `--motion-fast` | 140 ms | Buttons, tooltips, small notices |
| `--motion-dropdown` | 180 ms | Menus, popovers, mobile marketing drawer |
| `--motion-page` | 200 ms | Route content, header background |
| `--motion-modal` | 220 ms | Dialog/command palette enter + exit |
| `--motion-sidebar` | 250 ms | Sidebar width, labels, drawer |
| `--motion-panel` | 260 ms | Collapsible panels, chart path transitions |
| `--motion-reveal` | 560 ms | Marketing section reveal, entrance sequences |

Easings: `--ease-standard` (in-out), `--ease-enter` (decelerate), `--ease-exit` (accelerate).

Staggering is expressed in markup, not in repeated CSS: an element sets `--seq-index`, and `.seq-enter` computes `animation-delay: calc(var(--seq-index) * 80ms)`.

## 2. Layer tokens

One z-index scale, no arbitrary `z-[999]` values.

| Token | Purpose |
|---|---|
| `--layer-base` | Page foundation |
| `--layer-shell` | Persistent sidebar/topbar |
| `--layer-content` | Raised cards and sticky headers inside content |
| `--layer-floating` | Dropdowns, popovers, tooltips |
| `--layer-scrim` | Backdrop behind modals and mobile drawer |
| `--layer-modal` | Dialogs, command palette |
| `--layer-toast` | Notifications |
| `--layer-spotlight` | Onboarding spotlight cutout/popover |

## 3. Primitives

All in `frontend/src/components/ui/motion.tsx`.

| Primitive | Contract |
|---|---|
| `MOTION_DURATION` | Numeric mirror of the CSS tokens for JS timers (presence, spotlight). |
| `useReducedMotion()` | Live `matchMedia('(prefers-reduced-motion: reduce)')` subscription. |
| `useScrollLock(active)` | Re-entrant body scroll lock with scrollbar-gutter compensation. Nested overlays do not release each other's lock. |
| `useInViewOnce(options)` | One-shot `IntersectionObserver`, disconnects after first intersection, observes once per element. |
| `useAnimatedPresence(open, exitMs)` | Keeps an overlay mounted until its exit animation ends. Collapses to instant removal under reduced motion. |
| `MotionCollapsible` | CSS-grid row expansion (`0fr → 1fr`) plus opacity; `hidden` when closed so closed content is not tabbable. |
| `MotionDropdown` | Origin-aware enter/exit, Escape, outside click, focus restore to the trigger, stacking on `--layer-floating`. |
| `MotionPage` | Keyed on `pathname`; fades/lifts only the content region, never the shell. |

## 4. Surface contracts

| Surface | Enter | Exit | Notes |
|---|---|---|---|
| Marketing hero | `.seq-enter`, 80 ms stagger | — | CTA visible from the first frame; nothing blocks input. |
| Section reveal | `Reveal` (`opacity` + `translateY(1rem)`) | — | Fires once; observer disconnected after first hit. |
| Hero demonstration | Staged content reveal (`data-demo-stage`) | — | Runs once in view, jumps to complete under reduced motion, labelled "illustrative". |
| Mobile marketing drawer | `drawer-enter` | `drawer-exit`, then unmount | Escape + outside click + focus restore. |
| Auth screen | `.seq-enter` sequence | — | Phase changes cross-fade the label, never the button width. |
| Route content | 200 ms opacity/translate | — | Shell stable. |
| Sidebar | 250 ms width/labels | — | Active marker moves with the row. |
| Dropdown/popover | Origin-aware scale/opacity | Reverse | Focus returned to trigger. |
| Dialog / palette | 220 ms backdrop + panel | Reverse | Scroll lock, focus trap, Escape. |
| Toast | Slide/fade in | Slide/fade out | Auto-dismiss timer independent of animation. |
| Spotlight | Co-moving cutout + popover | Fade | Remeasures on scroll/resize, `scrollIntoView` before highlighting. |
| Charts | `path`/`rect` transitions | — | Values are real API data; no synthetic animation. |

## 5. Reduced motion

`@media (prefers-reduced-motion: reduce)` collapses spatial transitions to `0.01ms` and removes transforms/animations for entrance sequences, drawers, and the indeterminate bar. Opacity changes remain so state changes are still perceivable. Functionality never depends on an animation completing:

- `useAnimatedPresence` unmounts immediately.
- `MotionCollapsible` toggles `hidden` synchronously.
- Staged marketing content renders complete.
- Toasts still appear and dismiss.

## 6. Performance rules

- Animate `opacity`/`transform` only (plus `grid-template-rows` for collapsibles).
- Never animate `height`, `top`, `left`, `width` of content that reflows siblings — except the sidebar rail, which is an isolated flex column.
- No `setInterval` loops; staged sequences use chained `setTimeout` with cleanup.
- No animation on scroll handlers; header state is a boolean flip.
- Each animation has a purpose: orientation (route/spotlight), feedback (hover/press), continuity (auth/shell), hierarchy (reveal/entrance), or state (toast/expand).

## 7. Adding motion

1. Reuse a token; never introduce a raw millisecond value.
2. Reuse a primitive from `motion.tsx`; do not build a second presence/lock/dropdown.
3. Use `motion-safe:` for spatial transforms that are decorative.
4. Add a behavioural test (state/attribute/focus), not a class assertion.
