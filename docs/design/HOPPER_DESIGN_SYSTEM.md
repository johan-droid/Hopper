# Hopper Design System

> The implemented contract for Hopper's product UI. Tokens live in
> `frontend/src/styles/globals.css` and are surfaced through
> `frontend/tailwind.config.js`. Marketing and auth pages consume the same
> token set as the dashboard, so brand colour is defined once.
>
> Motion is part of the same contract: see
> [`HOPPER_MOTION_SYSTEM.md`](HOPPER_MOTION_SYSTEM.md) for tokens, primitives and
> per-surface behaviour, including the marketing and auth surfaces.

## 1. Design thesis

**Shape first, numbers only where they earn their place.** Hopper is a
diagnostic instrument, not a billboard: hierarchy comes from typography and
composition, every metric must trace to backend data, and every empty state
must explain itself. When in doubt, show the shape of the data and one
number that matters.

## 2. Color

### Surfaces (elevation ladder)

| Token | Dark | Use |
| --- | --- | --- |
| `canvas` | `#07090E` | Layer 0 page background |
| `base` | `#0B0E14` | Application structure: sidebar, topbar |
| `raised` | `#11151E` | Layer 2 primary panels and cards |
| `overlay` | `#191E29` | Focus panels, hover fills, skeletons, segmented controls |
| `inset` | `#04060A` | Wells, inputs, log and code viewports |
| `glass` | `#121620` @ 0.72 | Layer 4 floating surfaces (blurred + saturated) |

Borders are hairlines: `rgb(border-subtle / 0.07)` in dark, `0.10` in light.
Never a full-opacity border on a card. Surfaces carry a vertical sheen
(`--gradient-surface`, 4.5% white over the top 58%) so a panel reads as lit
from above rather than as a flat rectangle.

**Elevation ladder.** Elevation is a token, not an ad-hoc shadow:

| Token | Use |
| --- | --- |
| `shadow-e1` | Layer 2 panel at rest |
| `shadow-e2` (`= shadow-raised`) | Panel above a neighbour, active segment |
| `shadow-e3` | Elevated panel, tooltip, product frame |
| `shadow-e4` | Layer 4 floating surface (palette, menu, toast) |
| `shadow-glow-accent` | Layer 3 focus surface: 1px accent ring + accent bloom |

**Layer 0 ambient.** `.ambient-aurora` paints two soft accent pools (emerald
top-left, sky top-right) plus a faint rose pool at the bottom; `.ambient-grid`
masks a 64px technical grid to the top 62% of the page. Both are inert,
`pointer-events-none`, and sit inside an `isolate` shell at `-z-10`, so they can
never cover content or steal a click.

### Semantic tones

| Tone | Role | Dark value |
| --- | --- | --- |
| `accent` | Interactive voice: primary actions, active nav, links, focus | emerald `#10B981` |
| `accent-bright` | Hover/active step of the interactive voice | emerald-300 `#6EE7B7` |
| `signal` | Brand gradient only (mark, marketing headline) | sky `#38BDF8` |
| `success` | Status voice: things that are healthy | same hue, different treatment (dot + neutral text, see §4) |
| `warning` | Degraded, unverified, needs attention | amber `#FABD3C` |
| `danger` | Failures, destructive actions | rose `#FB7185` |
| `info` | Informational, secondary categories | blue `#60A5FA` |
| `neutral` | Inactive, muted states | — |

`signal` is deliberately not a status colour: it exists only so
`--gradient-brand` (emerald → sky) can mark the product identity on the logo,
the marketing headline and the metric rail. Nothing in the app uses it to
communicate state.

**Rule: the interactive voice and the status voice must never look
identical.** Interactive elements get filled/underlined/animated treatment;
status gets a `StatusDot` + neutral text unless severity demands a badge.
Healthy is the *default* state and must be the *quietest* state on screen.

### Text

| Token | Dark | Use |
| --- | --- | --- |
| `ink` | `#F0F4FA` | Primary content, values, page titles |
| `ink-secondary` | `#9EAABE` | Descriptions, secondary cells |
| `ink-muted` | `#76849A` | Labels, timestamps, metadata |
| `ink-faint` | `#606C80` | Eyebrow labels, footer, table headers |

Four ranks, not three: `ink-faint` exists so an uppercase eyebrow or a table
header can step back from the content it introduces without falling below
contrast. No rank is used for body prose.

## 3. Typography

| Level | Classes | Applied by |
| --- | --- | --- |
| Page eyebrow | `text-[10px] font-semibold uppercase tracking-eyebrow text-ink-muted` + 2px brand rail | `PageHeader` |
| Page title | `text-[26px] font-semibold leading-tight tracking-display text-ink sm:text-3xl` | `PageHeader` |
| Page description | `text-sm leading-relaxed text-ink-secondary`, max-w readable | `PageHeader` |
| Section title | `text-[13px] font-semibold tracking-[-0.01em] text-ink` | `CardHeader` |
| Primary metric | `font-mono text-[26px] font-semibold leading-none tabular-nums` | `MetricCard` |
| Table header | `text-[10px] font-semibold uppercase tracking-eyebrow text-ink-faint` | `DataTable` |
| Identifier (repo, sha, signature) | `font-mono text-xs/sm text-ink` | per screen |
| Body / cells | `text-xs/sm text-ink-secondary` | — |
| Metadata / timestamp | `text-[11px] text-ink-muted` | — |
| Status label | `text-[11px] font-medium` inside `Badge`/`StatusDot` | — |

Numerals in metrics, tables and timestamps are always tabular
(`tabular-nums`, `font-mono` for data). Body font is Inter; code is
JetBrains Mono. Never render all content at one size and one muted color.

## 4. Status rendering rules

1. **Healthy/Active** → `StatusDot tone="success"` + `text-ink-secondary`
   label. No green pill per row.
2. **Anomalous** (failed, unlinked, degraded, stale) → tone badge in
   `warning`/`danger` so the eye lands only on what needs it.
3. **Unknown/unverified** → `neutral` badge with explicit copy ("Configured
   server-side"), never a guess presented as a state.
4. Never encode status in color alone — every dot/badge carries a text label.

## 5. Spacing, radii, elevation

- Page gutter: `px-4 py-6 md:px-6 lg:px-8`; card padding `px-5`; stack gap
  between cards `mt-4` / grid `gap-4`.
- Radii: `sm` 6px (controls), `md` 10px (inputs, buttons, rows), `lg` 14px
  (cards, dialogs), `xl` 20px (floating modal panels). No pill radius on cards.
- Elevation: use the ladder in §2 (`e1`→`e4`). A card never carries a floating
  shadow, and two sibling cards never share the same elevation unless they are
  the same kind of information.

### Layered composition (Layers 0–5)

| Layer | What lives there | Implementation |
| --- | --- | --- |
| 0 Ambient | accent pools, technical grid, vignette | `AppShell` → `.ambient-aurora` / `.ambient-grid` / `.bg-radial-vignette` |
| 1 Structure | sidebar (`bg-base`), glass topbar, content column | `Sidebar`, `Topbar`, `AppShell` |
| 2 Surfaces | `Card` default (`surface`) | `.surface` + `shadow-e1` |
| 3 Focus | `Card variant="focus"` / `"elevated"` | `.surface-focus` (accent glow), `.surface-elevated` |
| 4 Floating | `Dialog`, `MotionDropdown`, toasts, tooltips | `.surface-floating` (blur + `shadow-e4`) |
| 5 Feedback | hover fill, press scale, focus ring, status dots | Tailwind transitions, `StatusDot` |

Different information types must not share one card style: the overview
verdict is a focus surface, trend panels are elevated, tables sit on primary
surfaces, and product frames use `shadow-e3`.

## 6. Motion

Z-index layers (all from `--layer-*`, mapped in `tailwind.config.js`):
`foundation` 0 · `surface` 10 · `shell` 20 · `floating` 30 · `scrim` 35 ·
`modal` 40 · `toast` 50.

| Token | Value | Use |
| --- | --- | --- |
| `--motion-instant` | 120ms | Press feedback, menu item hover |
| `--motion-fast` | 150ms | Hovers, colour, tooltips, overlay exit |
| `--motion-base` | 180ms | Shared base step (CSS only) |
| `--motion-dropdown` | 170ms | Dropdown / menu entry |
| `--motion-page` | 200ms | Route content entry |
| `--motion-modal` | 220ms | Modal / toast entry |
| `--motion-sidebar` | 250ms | Sidebar width, drawer, scrim |
| `--motion-panel` | 260ms | Collapsibles, chart, spotlight |

Easings: `--ease-standard` `cubic-bezier(0.2,0,0,1)` for state changes,
`--ease-enter` `cubic-bezier(0.16,1,0.3,1)` for arrivals, `--ease-exit`
`cubic-bezier(0.4,0,1,1)` for dismissals.

Primitives live in `frontend/src/components/ui/motion.tsx`:
`MotionPage` (route content), `MotionStaggerGroup`/`MotionStaggerItem`
(card-grid entrance, 0.04s stagger and 8px rise; plain wrappers under reduced
motion, used on Trends, Integrations, Settings, Members, and Security),
`MotionDropdown` (origin-aware floating surfaces
with Escape/outside-click dismissal and focus restoration), `MotionCollapsible`
(0fr→1fr grid with `inert` when collapsed), `useAnimatedPresence` (keeps an
overlay mounted for its exit), `useScrollLock` (re-entrant scroll lock with
scrollbar-gutter compensation), `useReducedMotion`, and `MOTION_DURATION`
mirroring the CSS tokens. Active-tab underlines use `motion.span layoutId`
within `MotionConfig reducedMotion="user"` (Feedback Center).

Allowed motion: page/panel entry fade+rise (≤8px), dropdown/toast fade+scale
(0.98→1), sidebar width and label fade, checklist/collapsible grid expansion,
chart bar/line transitions on real data, spotlight cutout that travels with the
target, skeleton pulse, indeterminate sync bar, toast auto-dismiss.
Forbidden: loops, layout thrash, delayed navigation or actions, fabricated data
animation, springs. `prefers-reduced-motion: reduce` keeps the tuned opacity-only
variants and collapses every spatial transition to an instant state change.

Forbidden: layout-shifting animation, delayed navigation, decorative chart
animation, springs. `prefers-reduced-motion: reduce` disables all of it via
the global CSS rule — new animation must use CSS transitions/animations so
that rule keeps working.

## 6.1 Marketing and auth: the Hallmark bento

The public surfaces (landing `/`, sign-in `/login`, sign-up `/signup`) are
rebuilt to the Hallmark design system at full depth, `theme: brand` (Hopper's own
palette and type, not a new theme). The layout language is a **bento** of
tiles that share one height, so no section floats in a band of dead air.

Rules that now bind these pages:

- **One idea per screen.** A tile carries one headline, one supporting sentence,
  one action and the facts that belong to it. Copy stays under ~80 words per
  900px of page; a section that needs more becomes its own object.
- **The hero fills the screen.** `lg:min-h-[calc(100dvh-6.5rem)]` on the hero and
  `flex-1` on the tiles inside it. Measured 1440×900: the hero's painted content
  ends between 756 and 908px, and the products' facts row rides the fold.
- **Product before marketing.** The sample diagnosis (`DiagnosisDemo`) is the
  hero's second tile, not a screenshot — it is the product's own output.
- **Sections breathe 120px apart** (`--section-gap`); headings carry ≥40px of air
  above them.
- **Type as the visual.** The headline is 2.75rem/3.5rem at `leading-[1.02]` and
  `tracking-display`; the lead tile is type only, so the product window beside
  it is the only picture on the page.
- **Auth is a gateway, not a landing page.** `/login` is one action tile plus one
  handshake panel (what you grant, what stays private, in a `<dl>`); the action is
  the only filled control. It has no site footer — the legal line lives at the
  action's foot.
- **Facts trace to code.** The hero's strip (`300 KB` tail · `< 50 ms` ingress ·
  `SHA-256` · `6` stages) and every demo value come from
  `log-slicer.ts`, the webhook timing budget and the orchestrator's stage list —
  never from invented numbers.

**Trap: `text-base` is a colour here.** `frontend/tailwind.config.js` defines a
`base` **colour** token (`surface-base`), so the font-size utility `text-base`
also emits `color: rgb(var(--surface-base))` and makes text invisible on the
canvas. Use `text-[1rem]` for body size on these pages. This is the root cause
of an earlier invisible-text defect.

**Trap: hydration and the demo.** The diagnosis demo starts at stage `0` on both
server and client; seeding it from `useState(reduced ? TOTAL_STAGES : 0)` produced
a hydration mismatch (React #418). Never branch initial state on a client-only
media query.

The static gate is `sloplint.mjs` (0 FAIL, 0 REFLEX on the current build; the two
remaining WARNs are the pricing window at the 80-word soft budget and the
single-section auth gateway — both intentional). Run it with the render tier:

```bash
CHROME_PATH=<chromium> HALLMARK_PUPPETEER=<puppeteer-core> \
  node ~/.agents/skills/hallmark/scripts/sloplint.mjs \
  src/features/marketing src/features/auth/AuthScreen.tsx \
  --genre modern-minimal --render \
  --url http://127.0.0.1:4173/ --url http://127.0.0.1:4173/login
```

Captures land in `frontend/.hallmark/shots/` (1280×800, 1440×900, 1920×1080
folds plus 1440 and 375 full pages).

## 7. Breakpoints

`sm` 640 · `md` 768 (drawer→static sidebar) · `lg` 1024 (multi-column grids)
· `xl` 1280 · `2xl` 1536. Verified viewports: 1920×1080, 1440×900, 1280×800,
1024×768, 768×1024, 390×844.

## 8. Component inventory

| Component | File | Notes |
| --- | --- | --- |
| `PageHeader` | `ui/primitives.tsx` | Optional eyebrow + title + description + actions; every route starts here |
| `Card`/`CardHeader` | `ui/primitives.tsx` | `variant` = `default` \| `elevated` \| `focus` \| `glass`; one surface per logical group |
| `Badge`/`StatusDot`/`Tone` | `ui/primitives.tsx` | See §4 |
| `MetricCard` | `ui/primitives.tsx` | Tone rail + 26px mono value; `unavailableReason` renders "Unavailable" — never a fake number |
| `EmptyState`/`ErrorState`/`InlineNotice` | `ui/primitives.tsx` | Empty states carry cause + next action |
| `Skeleton`/`Spinner` | `ui/primitives.tsx` | `aria-busy`/`aria-live` handled by `DataTable` |
| `DataTable`/`Pagination`/`SortHeader` | `ui/DataTable.tsx` | Sortable headers; hideOnMobile columns; keyboard row activation |
| `SearchInput` | `ui/primitives.tsx` | Shared filter input (replaces per-page hand-rolled inputs) |
| `AreaChart`/`BarChart`/`StackedBand`/`HealthRing`/`DistributionBar` | `ui/Chart.tsx` | Dependency-free SVG; every chart mirrors data in an sr-only table |
| `Tooltip`/`Toast`/`Breadcrumbs`/`CodeBlock`/`SegmentedNav` | `ui/feedback.tsx` | |
| `CommandPalette` | `ui/CommandPalette.tsx` | ⌘K; real routes only |
| `Dialog` | `ui/Dialog.tsx` | |
| `LogViewer` | `ui/LogViewer.tsx` | |

## 9. Shell and responsive rules

- Content column: `max-w-[1600px]`, centred, `px-4 py-6 md:px-6 lg:px-8 lg:py-8`.
- Shell: `relative isolate` so the Layer 0 ambient layer can sit at `-z-10`
  without covering content; the footer closes the column on every route.
- Topbar: a workspace → page context trail and the ⌘K search text appear from
  `lg` up; below that the topbar keeps icon-only controls so it never truncates
  at 768.
- `CardHeader` actions wrap and right-align (`ml-auto`) instead of overflowing
  the card; use it for filters rather than fixed-width rows.
- `Card` and `MetricCard` carry `min-w-0` so grid/flex children shrink to their
  track; wide tables and filter rows scroll inside the card instead of widening
  the page. Keep wrappers `min-w-0` too, including when staggering a grid with
  `MotionStaggerGroup`/`MotionStaggerItem`.
- Guided tour callout (`TourSpotlightOverlay.tsx`): 380px desktop card and
  `inset-x-3 bottom-3` mobile bottom sheet, both capped at
  `max-h-[calc(100dvh-1.5rem)]` with a fixed header/progress, scrollable body,
  and a two-row footer (quiet Exit · Chapters · Skip chapter above full-width
  Previous · Next). The chapter overview is a full-card sheet with a scrollable
  `<ol>` of untruncated titles/summaries; Escape closes it first and restores
  focus to the Chapters button. `WelcomeModal.tsx` previews the same 7-chapter
  path from `TOUR_DEFINITIONS`.
- Settings sub-navigation (`SettingsLayout.tsx`): one ordered, non-wrapping
  `SlidingPillGroup` segmented control (General · Members · Security ·
  Integrations · Feedback) inside a `w-fit max-w-full overflow-x-auto` scroller
  (`data-testid="settings-tabs-scroller"`). The active link scrolls into view
  on route change; no grouped inline labels or wrapping rows.
- Tables drop low-value columns below `md` via `Column.hideOnMobile`, but the
  identifying column must stay: repository detail keeps Workflow/job and hides
  Commit; Repositories keeps Repository/State/Open.

## 10. Verification

Run against the built app (`next build` + `next start`), locked by root `design.md`:

```bash
npm run lint                          # backend + frontend tsc --noEmit, clean
npm run test:frontend                 # 7 files / 62 tests passing
npm run build                         # backend tsup + Next.js 16.5 build
npm --prefix frontend run test:e2e    # 105 passed, 1 skipped (desktop + mobile)
```

Generated screenshots from `frontend/scripts/capture-design.mjs` write to the
gitignored `docs/design/screenshots/after/` directory (historical `before/`
and `after/` PNG archives were purged from git to eliminate ~18.9 MB of asset
bloat; canonical Playwright visual baselines live in
`frontend/e2e/visual.spec.ts-snapshots/` and theme parity references live in
`docs/design/screenshots/theme-parity/`).

`npx playwright test` covers the behaviour contract: desktop + mobile route
coverage, axe WCAG scans, light/dark/system themes, 7-chapter tour, and visual
baselines. Hopper is currently free to use with no billing or paid-tier gates.

## 11. Theme & visual remediation design (2026-12-16)

### Intent and why

Two verified defects and one unfinished surface prevent the product from
meeting its own theme contract. Production build and 48 screenshots were clean
on layout (zero horizontal overflow at 1440/768/390), but browser console after
a light-theme load of `/login` and `/signup` shows React #418 hydration
mismatch, and the landing page never responds to the selected theme because its
`.hop-landing` wrapper has no `data-theme`. The light console ambient/chart
wash is a lower-severity polish gap. Fix these at their source rather than
rewriting a mature, token-driven system.

### Goals

- No hydration mismatch in any light/dark/system combination on any route.
- Landing honors the stored Light/Dark/System preference and exposes the same
  toggle language as the auth gateway.
- Light console surfaces form a deliberate canvas → base → raised → overlay
  ladder with readable contrast; chart wells read as recessed panels, not a
  muddy wash.
- No new theme store, no competing token system, no new packages, no change to
  backend or component public APIs.

### Non-goals / anti-goals

- No deletion of the field-guide landing identity or the forest console.
- No merge of `tokens.css` into `globals.css`; the cascade is intentional and
  documented, and merging it is a separate decision with a large blast radius.
- No weakening of visual/E2E assertions to obtain a green result.

### Constraints

- Single theme source of truth: `useUiStore` (`hopper.ui`), `useResolvedTheme`,
  and the pre-paint bootstrap script in `app/layout.tsx`.
- Token cascade: `globals.css` → `tokens.css` → `marketing/tokens.css`.
- Verification ladder in root `AGENTS.md` §5.2; delivery to `origin/main`.

### Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| A — consolidate every token layer into one visual language | Removes the documented dual identity; large regression risk | Rejected |
| B — evidence-driven remediation at the verified root causes | Minimal diff, preserves identity and 105 passing E2E tests | **Selected** |
| C — redesign/rebuild the system and dashboard | Highest risk, no evidence of need | Rejected |

### The decided how (builder's calls)

1. **Hydration (root cause, one edit).** `useResolvedTheme()` currently seeds
   `prefersDark` from `getSystemPrefersDark()`, which is `true` on the server
   and `false` for a light-OS client. Gate the return value on a mounted flag so
   the server render and the first client render are both the stable SSR value;
   resolve the real preference after mount. Fixing this in the shared hook
   corrects every consumer at once (`data-theme`, icons and labels in
   `AuthScreen`, `Topbar`, `SettingsPage`) instead of patching individual sites.
2. **Landing theme.** Add `data-theme` to the `.hop-landing` wrapper in
   `LandingPage` so the existing `.hop-landing[data-theme='dark']` tokens apply.
   Extract the auth gateway's theme toggle into one shared primitive used by
   both the landing nav and `AuthScreen`, so both surfaces switch the same way.
3. **Light console polish.** Reduce the ambient glow/grid/vignette opacity in
   `.light` and soften the chart inset fill so the light ladder reads as paper
   surfaces with recessed wells rather than a grey-green wash. Keep the hard
   print-shadow accent — it is the intended field-guide signature.
4. **Regression coverage.** Add E2E assertions: landing follows stored theme
   and has a working toggle; light-OS auth load emits no page/console error.
   Re-run the full verification ladder and both-theme visual capture.
5. **Documentation.** Record resolved/fixed issues in
   `docs/project/CURRENT_STATE.md` and `docs/project/KNOWN_ISSUES.md`.

### Left to the builder

Exact files are to be confirmed by reading the code before editing; no change
may proceed until this design is approved.

**Status (2026-12-16): implemented.** `useResolvedTheme` is mount-gated; the
shared `ThemeToggle` serves `/login`, `/signup` and the landing nav;
`.hop-landing` carries `data-theme`; `.light` ambient layers and the chart fill
are softened. Ruling: the landing retains its documented paper field-guide
identity in both themes — `data-theme` flips native UI, dark bands and
`color-scheme` rather than inverting the whole page.

## 12. Final code-review remediation design (2026-12-16)

### Intent and why

The prior remediation fixed hydration and `data-theme` wiring but deliberately
left the landing paper in dark mode. The final review requires complete
light/dark coverage on every public and authenticated surface and one genuine
visual contract between the public pages and the console, while preserving the
landing's editorial identity. It also requires the production-parity startup/
shutdown path to be verified by real execution and a leaked test timer to be
fixed. Audit evidence: dark landing measured identical to light
(`bg rgb(246,243,232)`, `h1 rgb(21,33,25)`); `test-orchestrator.mjs` child exits
in 292 ms while its 10 s timeout keeps the suite alive (wall 18.78 s).

### Goals

- Landing/login/signup render a real dark theme: dark forest ground, paper ink,
  readable borders/focus, brand marks and specimen panels intact.
- Public and authenticated surfaces resolve the **same semantic token names**
  (`--surface-*`, `--text-*`, `--border-*`, `--accent`, radii, elevation);
  the landing keeps its own print-shadow expression of those tokens.
- Public theme control exposes Light / Dark / System, matching Topbar/Settings,
  all backed by the single `hopper.ui` store.
- No improper hardcoded colors; systematic spacing and shared primitives only.
- Production-parity stack verified by real SIGINT and SIGTERM runs with worker
  drain, DB-pool close, and zero orphan processes on isolated ports.
- Leaked timers in process-supervision tests removed with cleanup in `finally`.

### Non-goals / anti-goals

- No wholesale migration of landing to dashboard primitives, no CSS filter
  inversion, no new dependencies, no second theme store.
- No weakening of existing E2E/visual assertions to obtain green CI.
- No deployment, production infra, environment or DB mutation.

### Constraints

- Single theme state: `useUiStore` + `useResolvedTheme` + pre-paint bootstrap.
- Token cascade: `globals.css` → `tokens.css` → `marketing/tokens.css`.
- Repo `AGENTS.md` verification ladder and `origin/main` delivery policy.
- Latest explicit brief authorizes a **read-only** reviewer subagent for
  independent review; implementation stays single-agent.

### Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| A — one semantic contract, two expressions | Real dark landing + shared tokens/primitives, preserves identity | **Selected** |
| B — migrate landing to dashboard primitives | Uniform but destroys editorial identity, high regression risk | Rejected |
| C — raw ladder flip only | Small diff but leaves two visual contracts and System gap | Rejected |

### The decided how (builder's calls)

1. **Dark landing.** In `.hop-landing[data-theme='dark']` override the raw
   `--lh-paper*` and `--lh-ink*` ladders to forest/paper values. Remap the
   intentional paper-on-forest text and borders (`hero.tsx:60`,
   `diagnosis-demo.tsx:79`, `capabilities.tsx:51,58,63,100`,
   `cta-footer.tsx:49,52`, `landing.css:31,33,145,160,232-238`) to the stable
   `--lh-on-panel*` / `--lh-paper-dim` tokens so they stay readable in both
   themes. Pick the grasshopper mark variant from the resolved theme where the
   mark sits on a paper surface.
2. **Semantic contract.** Define common semantic aliases scoped to
   `.hop-landing` so shared UI primitives and the console consume the same
   names, with landing-specific values (print hard-shadow, 3px radius) kept as
   an expression layer. Prefer shared primitives over duplicate styling.
3. **Theme control.** Extend the shared `ThemeToggle` to expose System in
   addition to Light/Dark with accessible labels and tests, reusing
   `THEME_OPTIONS` and the existing store.
4. **Timer cleanup.** Store timeout handles in `Promise.race` blocks
   (`test-orchestrator.mjs:442-445`, `live-session-test.mjs:65-68,107`), clear
   them when the child settles, keep failure semantics, and add a regression
   assertion on process exit latency.
5. **Production lifecycle.** Build both targets, verify `.next/BUILD_ID`, run
   `start-prod.mjs` on isolated ports with a dummy webhook secret, verify
   frontend/backend/worker/PostgreSQL and a health request, send SIGINT then
   SIGTERM, verify worker drain, pool close, and zero orphans with `stop.mjs`.
6. **Verification.** Full `AGENTS.md` §5.2 ladder, both-theme visual captures
   on desktop/mobile for all scoped routes, independent read-only reviewer
   pass, then commit and push to `origin/main` and verify CI for that SHA.

### Left to the builder

Exact token names and component call sites are to be confirmed by reading the
code before each edit; every change follows a failing test where behavior
changes.

