# Hopper Design System (`DESIGN_SYSTEM.md`)

Hopper's visual system pairs engineering-grade precision with a botanical field-console identity anchored around its custom pixel-art grasshopper mascot (`HopperMark`), dark graphite / warm paper surfaces, botanical emerald/fern accents, and tabular monospace technical telemetry.

---

## 1. Brand Assets (`frontend/public/brand/` & `frontend/src/features/marketing/brand.tsx`)

| Asset / Component | Purpose | Location |
|---|---|---|
| `HopperMark` | crispEdges `32x22` SVG pixel-art grasshopper (`light`, `dark`, `mono`, `mono-dark`) | `frontend/src/features/marketing/brand.tsx` |
| `favicon.svg`, `hopper-app-icon.svg` | Browser favicon & app icon | `frontend/public/` / `frontend/public/brand/` |
| `hopper-mark.svg`, `hopper-mark-dark.svg` | Full-color grasshopper mark for light and dark surfaces | `frontend/public/brand/` |
| `hopper-mark-mono.svg`, `hopper-mark-mono-dark.svg` | Monochrome mark variants | `frontend/public/brand/` |
| `hopper-wordmark.svg`, `hopper-wordmark-dark.svg` | Hopper wordmark lockups | `frontend/public/brand/` |

---

## 2. Color Tokens (`frontend/src/styles/globals.css` & `frontend/src/features/marketing/tokens.css`)

### Authenticated Console Tokens (`globals.css`)
- **Dark Mode (Default):**
  - `--surface-canvas`, `--surface-base`, `--surface-raised`, `--surface-overlay`, `--surface-inset`
  - `--accent`: `16 185 129` (botanical emerald)
  - `--text-primary`, `--text-secondary`, `--text-muted`, `--text-faint`
- **Light Mode (`.light`):**
  - `--surface-canvas`: `247 249 251`
  - `--surface-base` / `--surface-raised`: `255 255 255`
  - `--surface-overlay`: `242 245 249`
  - `--surface-inset`: `232 237 243`
  - `--accent`: `5 150 105`, `--accent-bright`: `16 160 112`, `--accent-deep`: `3 105 75`
  - Semantic statuses: `--success: 5 150 105`, `--warning: 158 73 6`, `--danger: 180 20 58`, `--info: 29 78 216`

### Marketing & Auth Tokens (`tokens.css`)
- `.hop-landing` / `.hop-landing[data-theme='dark']`: `--lh-paper`, `--lh-ink`, `--lh-fern`, `--lh-moss`, `--lh-lime`, `--lh-rust`

---

## 3. Typography & Layout Rules

- **Sans UI Font:** `var(--font-sans)` for headings, navigation, labels, and body copy.
- **Technical Monospace:** `var(--font-mono)` with `font-variant-ligatures: none` for SHA-256 failure signatures, commit SHAs, timestamps, IDs, and log windows.
- **Numeric Alignment:** `tabular-nums` for percentages, run counts, and step counters.

---

## 4. Z-Index & Motion Tokens (`globals.css`)

- **Z-index layers:** `--layer-foundation: 0`, `--layer-surface: 10`, `--layer-shell: 20`, `--layer-floating: 30`, `--layer-scrim: 40`, `--layer-modal: 50`, `--layer-toast: 60`.
- **Motion durations:** `--motion-instant: 120ms`, `--motion-fast: 150ms`, `--motion-base: 180ms`, `--motion-dropdown: 170ms`, `--motion-page: 200ms`, `--motion-modal: 220ms`, `--motion-sidebar: 250ms`, `--motion-panel: 260ms`.
- **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` collapses spatial transitions (`scroll-behavior: auto`) while keeping color/opacity feedback functional.

---

## 5. Core UI Primitives (`frontend/src/components/ui/`)

- `primitives.tsx`: `Badge`, `Button`, `IconButton`, `Card`, `CardHeader`, `CopyButton`, `EmptyState`, `ErrorState`, `InlineNotice`, `Input`, `Kbd`, `PageHeader`, `Select`, `Skeleton`, `StatusDot`.
- `DataTable.tsx`, `Chart.tsx` (`AreaChart`, `StackedBand`), `Dialog.tsx`, `NativeModal.tsx`, `LogViewer.tsx`, `feedback.tsx` (`Breadcrumbs`, `Tooltip`, `useToast`), `motion.tsx` (`MotionDropdown`).
