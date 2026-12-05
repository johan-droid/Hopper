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
| `canvas` | `#090B10` | Page background |
| `inset` | `#06080C` | Wells, inputs, code blocks, scrollbar tracks |
| `raised` | `#0F121A` | Cards, sidebar, topbar, dialogs |
| `overlay` | `#161B26` | Hover fills, secondary buttons, skeleton, segmented controls |

Borders are hairlines: `rgb(border-subtle / 0.08)` in dark, `0.10` in light.
Never a full-opacity border on a card. One `shadow-raised` token exists for
floating layers (menus, toasts, dialogs).

### Semantic tones

| Tone | Role | Dark value |
| --- | --- | --- |
| `accent` | Interactive voice: primary actions, active nav, links, focus | emerald `#10B981` |
| `success` | Status voice: things that are healthy | same hue, different treatment (dot + neutral text, see §4) |
| `warning` | Degraded, unverified, needs attention | amber `#F5A50B` |
| `danger` | Failures, destructive actions | rose `#F43F5E` |
| `info` | Informational, secondary categories | blue `#3B82F6` |
| `neutral` | Inactive, muted states | — |

**Rule: the interactive voice and the status voice must never look
identical.** Interactive elements get filled/underlined/animated treatment;
status gets a `StatusDot` + neutral text unless severity demands a badge.
Healthy is the *default* state and must be the *quietest* state on screen.

### Text

| Token | Dark | Use |
| --- | --- | --- |
| `ink` | `#F4F6FA` | Primary content, values, page titles |
| `ink-secondary` | `#94A3B8` | Descriptions, secondary cells |
| `ink-muted` | `#64748B` | Labels, timestamps, metadata |

## 3. Typography

| Level | Classes | Applied by |
| --- | --- | --- |
| Page title | `text-2xl font-semibold tracking-tight text-ink` | `PageHeader` |
| Page description | `text-sm text-ink-secondary`, max-w readable | `PageHeader` |
| Section title | `text-sm font-semibold text-ink` | `CardHeader` |
| Primary metric | `font-mono text-3xl font-semibold tabular-nums` | `MetricCard` |
| Table header | `text-[11px] font-medium uppercase tracking-wide text-ink-muted` | `DataTable` |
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
  (cards, dialogs). No pill radius on cards.
- Shadows: one `shadow-raised` for floating layers only; cards use borders,
  not shadows.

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
`MotionPage` (route content), `MotionDropdown` (origin-aware floating surfaces
with Escape/outside-click dismissal and focus restoration), `MotionCollapsible`
(0fr→1fr grid with `inert` when collapsed), `useAnimatedPresence` (keeps an
overlay mounted for its exit), `useScrollLock` (re-entrant scroll lock with
scrollbar-gutter compensation), `useReducedMotion`, and `MOTION_DURATION`
mirroring the CSS tokens.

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

## 7. Breakpoints

`sm` 640 · `md` 768 (drawer→static sidebar) · `lg` 1024 (multi-column grids)
· `xl` 1280 · `2xl` 1536. Verified viewports: 1920×1080, 1440×900, 1280×800,
1024×768, 768×1024, 390×844.

## 8. Component inventory

| Component | File | Notes |
| --- | --- | --- |
| `PageHeader` | `ui/primitives.tsx` | Title + description + actions; every route starts here |
| `Card`/`CardHeader` | `ui/primitives.tsx` | One surface per logical group |
| `Badge`/`StatusDot`/`Tone` | `ui/primitives.tsx` | See §4 |
| `MetricCard` | `ui/primitives.tsx` | `unavailableReason` renders "Unavailable" — never a fake number |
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

- Content column: `max-w-[1600px]`, centred, `px-4 py-6 md:px-6 lg:px-8`.
- Topbar: the route label and the ⌘K search text appear from `lg` up; below
  that the topbar keeps icon-only controls so it never truncates at 768.
- `CardHeader` actions wrap and right-align (`ml-auto`) instead of overflowing
  the card; use it for filters rather than fixed-width rows.
- Tables drop low-value columns below `md` via `Column.hideOnMobile`, but the
  identifying column must stay: repository detail keeps Workflow/job and hides
  Commit; Repositories keeps Repository/State/Open.

## 10. Verification

Run on the branch, against the built app (`next build` + `next start`):

```bash
npm --prefix frontend run lint        # tsc --noEmit, clean
npm --prefix frontend run test        # 6 files / 52 tests passing
npm --prefix frontend run build       # 20 routes generated
```

Screenshots in `docs/design/screenshots/after/` were captured from that build
with `/api/**` stubbed by Playwright fixtures (see `screenshots/README.md`).
They verify layout, hierarchy and overflow — not backend behaviour. At every
captured viewport the page reported no horizontal overflow and no console
errors.

Known limitations (unchanged, documented in-product): no workspace-wide
activity endpoint (Activity is per repository), no repository health/last-sync
field, billing usage not exposed, profile editing not wired to a validated
form.

