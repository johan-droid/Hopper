# Hopper Motion System

> **Scope:** Every user-facing surface — public marketing, authentication, and the authenticated application.
> **Source of truth:** `frontend/src/components/ui/motion.tsx`, `frontend/src/components/ui/MotionPrimitives.tsx`, `frontend/src/styles/tokens.css` (timing tokens) and `frontend/src/styles/motion.css` (CSS micro-interaction layer).
> **Last verified:** December 26, 2026 (`npm run lint`, `npm run build`, frontend Vitest suite, `npx playwright test`).

Hopper uses a **hybrid** motion layer:

- **Motion 15.x (`motion/react`)** for component and layout transitions: overlays, dropdowns, route content, staggered groups, chart reveals, execution-summary cards and sliding pills.
- **CSS transitions/keyframes** (`motion.css`, `globals.css` utilities) for hover/press feedback, log-line flashes, collapse wrappers, landing/auth entrance sequences and the theme view transition.

There is no Framer Motion v11 package, no GSAP, no CSS-only-only architecture, and no second token set. `MotionConfig` in `frontend/app/providers.tsx` centralises `reducedMotion="user"` and a default spring (`stiffness: 460, damping: 34, mass: 0.85`).

---

## 1. Timing tokens

Defined once in `frontend/src/styles/tokens.css` (`:root`) and mapped in `frontend/tailwind.config.js`.

| Token | Value | Used for |
|---|---:|---|
| `--motion-instant` | 120 ms | Hover/press feedback, colour ticks |
| `--motion-fast` | 150 ms | Buttons, tooltips, small notices |
| `--motion-dropdown` | 170 ms | Menus, popovers |
| `--motion-page` | 200 ms | Route content |
| `--motion-modal` | 220 ms | Dialog/command palette enter + exit |
| `--motion-sidebar` | 250 ms | Sidebar width, labels |
| `--motion-panel` | 260 ms | Collapsible panels, chart transitions |
| `--motion-reveal` | 560 ms | Marketing/auth entrance sequences |

Easings: `--ease-standard` (in-out), `--ease-enter` (decelerate), `--ease-exit` (accelerate).
`motion.css` adds micro-interaction curves: `--ease-spring` (press release), `--dur-press`, `--dur-spring`, `--dur-pulse` (all aliases of the semantic tokens where possible).

JavaScript mirrors live in `MOTION_DURATION` (`motion.tsx`). Components should reuse these values rather than raw millisecond literals.

## 2. Layering tokens

One z-index scale in `tokens.css`, mapped in `tailwind.config.js`, no arbitrary `z-[999]` values.

| Token | Purpose |
|---|---|
| `--layer-foundation` | Page foundation |
| `--layer-surface` | Surfaces |
| `--layer-shell` | Persistent sidebar/topbar |
| `--layer-floating` | Dropdowns, popovers, palettes |
| `--layer-scrim` | Backdrop behind modals/overlays |
| `--layer-modal` | Dialogs, command palette, tour spotlight |
| `--layer-toast` | Notifications |

## 3. Motion primitives (`motion.tsx`)

| Primitive | Contract |
|---|---|
| `MOTION_DURATION` | Numeric mirror of the CSS timing tokens. |
| `MOTION_SPRING` | Shared spring presets: `snappy` (dropdowns/palette), `panel` (cards/sections), `gentle` (meter fills/rings), plus `page` (route fade). |
| `useReducedMotion()` | Live `matchMedia('(prefers-reduced-motion: reduce)')` subscription. |
| `useScrollLock(active)` | Re-entrant body scroll lock with scrollbar-gutter compensation. |
| `useAnimatedPresence(open, exitMs)` | Shared helper for mount/unmount timing; collapses to instant removal under reduced motion. |
| `useInViewOnce(options)` | One-shot `IntersectionObserver` helper exported for opt-in reveals. |
| `MotionCollapsible` | CSS-grid row expansion (`0fr → 1fr`) plus opacity; disabled and `inert` when closed. |
| `MotionDropdown` | Origin-aware enter/exit, Escape, outside click, focus restore to the trigger, stacked on `--layer-floating`. |
| `MotionPage` | Keyed on route; fades/lifts only the content region, never the shell. |
| `MotionStaggerGroup` / `MotionStaggerItem` | Variant-based staggered entrance (0.04s children, panel spring); renders plain `div`s under reduced motion. |

`MotionPrimitives.tsx` adds the tactile primitives:

| Primitive | Contract |
|---|---|
| `useClickPulse` / `ClickPulseOverlay` | Pointer-origin click ring (`.hp-pulse-ring`); disabled under reduced motion. |
| `TactileButton` | Button with `.hp-press`, `aria-busy` while loading, and icon-pop state feedback. |
| `SlidingPillGroup` | `layoutId`-driven active pill for segmented controls and tabs. |

## 4. CSS micro-interaction layer (`motion.css`)

Hover, press and small state transitions stay in CSS so they cost no React render:

| Class | Use |
|---|---|
| `.hp-press` / `.hp-row-press` | Tactile press/spring release on buttons, chips, rows |
| `.hp-pulse-ring` | Click pulse ring spawned by `ClickPulseOverlay` |
| `.hp-enter` | Staggered card/field entrance (`--stagger` index) |
| `.hp-pop-in` | Popover/modal spring entrance |
| `.hp-icon-pop` | Copy → check icon swap |
| `.hp-line-flash` | Cited log-line flash in `LogViewer` |
| `.hp-alert-enter` | Restrained error banner nudge |
| `.hp-collapse` | Collapsible wrapper (`QuickStartStrip`, auth dev panel) |
| `.hp-live-ping` | Live sync dot pulse |
| `.hp-meter-fill` / `.hp-cell-rise` / `.hp-line-reveal` | Dashboard meter, day-strip cells, sparkline/reveal |
| `.hp-row-arrow` | Row link arrow nudge on hover/focus |
| `.seq-enter` | Coordinated first-paint sequence on landing/auth (`--seq-index`) |

`globals.css` owns the route/modal/toast/tour keyframes (`page-enter`, `dropdown-*`, `modal-*`, `native-dialog-enter`, `tour-*`, `toast-*`, `indeterminate-bar`) with their reduced-motion variants. `motion.css` owns the tactile layer and the theme view transition (`::view-transition-new(root)`).

## 5. Surface contracts

| Surface | Enter | Exit | Notes |
|---|---|---|---|
| Marketing landing | `.hp-enter`, `page-enter`, theme view transition | — | Static bento layout; no scroll-jacking, parallax or continuous background loops |
| Auth screen | `.hp-enter` sequence, `MotionPrimitives` tabs | — | Shared `AuthScreen` for `/login`, `/signup`, `/auth` |
| Route content | `MotionPage` (`MOTION_SPRING.page`) | — | Shell stable |
| Sidebar | 250 ms width/labels | — | Collapse/expand via CSS transitions |
| Dropdowns/popovers | `MotionDropdown` spring | Reverse | Focus returned to trigger |
| Dialog / palette | `Dialog`/`CommandPalette` panel spring + backdrop fade | Reverse | Scroll lock, focus trap, Escape |
| Toasts | `toast-enter` | `toast-exit` | Auto-dismiss timer independent of animation |
| Dashboard KPI grid | `MotionStaggerGroup` | — | One group, not per-card loops; plain layout under reduced motion |
| Charts | Motion `pathLength`/`scaleX` one-shot reveal | — | Values are real API data; no synthetic motion |
| Execution summary | `ExecutionTimeline` card stagger | — | Content derived from stored fields; no invented timing |
| Tour spotlight | `tour-*` keyframes + measured cutout | Fade | Remeasures on scroll/resize; pulse runs twice then rests |

## 6. Reduced motion

`MotionConfig reducedMotion="user"` disables Motion's transform/layout animations when the OS preference is set. Captures in `motion.css` and `globals.css`:

- `@media (prefers-reduced-motion: reduce)` collapses spatial transitions to `0.01ms` and removes transforms/animation on entrance sequences, drawers, the indeterminate bar, pulse rings, meter fills and heat cells.
- Opacity feedback remains so state changes stay perceivable.
- `MotionStaggerGroup`/`MotionStaggerItem` render plain elements, `MotionCollapsible` toggles synchronously, and chart/timeline animations skip their initial state.
- `layout.tsx` theme bootstrap and the theme view transition both respect the preference.

## 7. Performance rules

- Prefer `opacity` and `transform` (`scaleX` for bars, `pathLength` for SVG lines).
- No continuous background animations, parallax or scroll-driven effects.
- No animation on scroll handlers or on routine data refreshes beyond short value tweens (`CountUp`, chart reveals) that are tied to actual data changes.
- Each animation has a purpose: orientation (route/overlay), feedback (hover/press), continuity (shell), hierarchy (entrance), or state (toast/expand).

## 8. Adding motion

1. Reuse a timing token or `MOTION_SPRING`; never introduce a raw millisecond value.
2. Reuse a primitive from `motion.tsx`/`MotionPrimitives.tsx`; do not build a second presence/lock/dropdown.
3. Use `motion-safe:` or the reduced-motion branch for spatial transforms.
4. Add a behavioural test (state, attribute, focus, computed style), not a class assertion.
