# Hopper Design System

> The implemented contract for Hopper's product UI. It reflects the code on `main` as of December 26, 2026.
>
> **Token ownership:** `frontend/src/styles/tokens.css` is the single source of truth for semantic tokens (surfaces, text, borders, accents, status tones, radii, elevation, motion, layering). `frontend/src/styles/globals.css` owns structure and utilities only. `frontend/src/styles/motion.css` adds the CSS micro-interaction layer using the same tokens. `frontend/tailwind.config.js` maps tokens to utilities. Marketing/auth scoped `--lp-*` values in `frontend/src/features/marketing/landing/landing-theme.css` mirror the same Obsidian/Emerald palette and never define a second brand.
>
> Motion is part of the same contract: see [`HOPPER_MOTION_SYSTEM.md`](HOPPER_MOTION_SYSTEM.md).

## 1. Design thesis

**Shape first, numbers only where they earn their place.** Hopper is a diagnostic instrument, not a billboard: hierarchy comes from typography and composition, every metric must trace to backend data, and every empty state must explain itself.

## 2. Color

### Surfaces (dark default)

| Token | Dark | Light | Use |
|---|---|---|---|
| `surface-canvas` | `#09090B` | `#FAFAFA` | Layer 0 page ground |
| `surface-base` | `#0E0E11` | `#FFFFFF` | Sidebar, topbar |
| `surface-raised` | `#111114` | `#FFFFFF` | Primary panels and cards |
| `surface-overlay` | `#18181D` | `#F4F4F5` | Elevated panels, hover, menus |
| `surface-inset` | `#0C0D11` | `#F4F4F5` | Wells and inputs; `.surface-inset` / `.hop-log-surface` stay always-dark |
| `surface-glass` | `#111114` @ 0.85 | `#FFFFFF` @ 0.86 | Topbar |

Borders are hairlines: `--border-subtle` at `--border-subtle-alpha` (0.10). Stronger borders use `--border-strong-alpha` (0.18). Surfaces carry a restrained vertical sheen (`--gradient-surface`) that disappears in light mode.

**Elevation ladder.** `shadow-e1` (resting panel) → `shadow-e2` (`shadow-raised`, panel above neighbour) → `shadow-e3` (elevated panel) → `shadow-e4` (floating surface) → `shadow-glow-accent` (focus surface: 1px accent ring). No blur-heavy glass panels.

**Ambient layer.** `.hop-app-grid` masks a faint technical grid toward the top; `.hop-app-glow` adds one restrained emerald pool. Both are inert and never intercept input.

### Semantic tones

| Tone | Dark | Light |
|---|---|---|
| `accent` | Emerald 500 `#10B981` | Emerald 700 `#047857` |
| `accent-bright` | `#34D399` | `#065F46` |
| `accent-contrast` (text on accent) | `#042F2E` | `#FFFFFF` |
| `success` | `#10B981` | `#047857` |
| `warning` | `#F59E0B` | `#92400E` |
| `danger` | `#FB7185` | `#BE123C` |
| `info` | `#60A5FA` | `#1D4ED8` |

`action` / `action-hover` / `action-contrast` alias the accent for primary controls. The interactive voice and the status voice are never identical: interactive controls are filled or underlined, while status uses a `StatusDot` plus label unless severity needs a badge.

### Text

| Token | Dark | Light | Use |
|---|---|---|---|
| `text-primary` | `#F4F4F6` | `#09090B` | Titles, values, primary copy |
| `text-secondary` | `#A1A1AA` | `#52525B` | Descriptions, secondary cells |
| `text-muted` | `#8B8B99` | `#5C5C68` | Labels, timestamps, metadata |
| `text-faint` | `#848492` | `#62626E` | Eyebrows, table headers (kept ≥ 5:1) |

Terminal/log wells (`.surface-inset`, `.hop-log-surface`) keep a dark local token scope in both themes so log contrast stays stable.

## 3. Typography

- Sans: self-hosted **Inter** (`--font-sans`). Mono: self-hosted **JetBrains Mono** (`--font-mono`).
- Page eyebrow `text-[10px] font-semibold uppercase tracking-eyebrow text-ink-muted`; page title `PageHeader` (`text-[26px]` → `sm:text-3xl`, `tracking-display`); section title in `CardHeader` (`text-[13px]`).
- Minimum functional size `11px`; labels `text-xs`; body/cells `text-sm`.
- Numerals in metrics, tables and timestamps use `tabular-nums`; identifiers (repo, SHA, signature) use mono.
- Display tracking is `--tracking-display` (`-0.022em`).

## 4. Status rendering rules

1. **Healthy/Active** → `StatusDot tone="success"` + neutral label. No green pill per row.
2. **Anomalous** (failed, degraded, stale, incomplete) → `warning`/`danger` badge so the eye lands only where needed.
3. **Unknown/unverified** → `neutral` badge with explicit copy, never a guess presented as a state.
4. Never encode status in colour alone — every dot/badge carries a text label.

## 5. Spacing, radii, elevation

- Page gutter `px-4 py-6 md:px-6 lg:px-8`; card padding `px-5`; stack gaps `mt-4` / `gap-4`.
- Radii (tokens in `tokens.css`, mapped in Tailwind): `sm` 6px, `md` 8px, `lg` 12px, `xl` 16px.
- Cards use `.surface`; focus panels `.surface-focus`; elevated `.surface-elevated`; floating surfaces `.surface-floating`; log/evidence wells `.surface-inset` / `.hop-terminal-well`.
- Two sibling cards do not share the same elevation unless they are the same kind of information.

### Layered composition

| Layer | Lives there | Implementation |
|---|---|---|
| 0 Ambient | grid, restrained accent glow | `AppShell` → `.hop-app-grid` / `.hop-app-glow` |
| 1 Structure | sidebar, topbar, content column | `Sidebar`, `Topbar`, `AppShell` |
| 2 Surfaces | `Card` default | `.surface` + `shadow-e1` |
| 3 Focus | `Card variant="focus"` / `"elevated"` | `.surface-focus`, `.surface-elevated` |
| 4 Floating | `Dialog`, `MotionDropdown`, toasts | `.surface-floating` |
| 5 Feedback | hover fill, press scale, focus ring, status dots | Tailwind transitions, `MotionPrimitives` |

## 6. Motion

Hybrid architecture: **Motion 15.x** for component/layout transitions, **CSS** for hover/tactile micro-interactions, centralised through `MotionConfig`, `MOTION_SPRING` and CSS timing tokens. Reduced motion removes spatial transforms and continuous decoration while keeping opacity feedback. Full contract: [`HOPPER_MOTION_SYSTEM.md`](HOPPER_MOTION_SYSTEM.md).

## 7. Dashboard data integrity

The overview aggregates repository failures through `dashboard-data.ts` and `health.ts`:

- **Completeness states:** `loading`, `empty`, `complete`, `sampled`, `partial`, `unavailable` (derived by `deriveDataState`). They are never conflated.
- **Sampling:** at most 8 repositories are aggregated (`MAX_REPOS_FOR_AGGREGATE`), prioritising repositories with recent diagnoses. When more repositories exist, the page shows `Sampled from N of M repositories`, the health hero qualifies the score as sampled (`health-scope-note`) and shows a `Sampled scope` badge.
- **Query failures:** a failed repository request is recorded in `unavailableRepoIds`, never turned into an empty failure list. All-failed feeds render `Unavailable` KPIs, no activity chart and a retry; mixed results render `Partial data` plus the notice "Some repository data could not be retrieved. Workspace metrics may be incomplete." with retry.
- **KPI calculations:**
  - Recent failures = failures inside the selected window from responding sampled repositories.
  - Diagnosed rate = failures in the window whose `id` matches a stored diagnosis `failureId` (`computeDiagnosedRate`); `null` without failures; unavailable when any feed is missing or diagnoses failed.
  - Flaky signatures = distinct signatures with flakiness score ≥ 60 from stored diagnoses (`countFlakySignatures`).
  - Repository sync health = GitHub sync status API (`describeSyncHealth`); error → `Unavailable`.
  - Workspace health = transparent rule-engine heuristic over the same window plus stored diagnoses; no data → `Unknown` / `score: null`; sampled or partial feeds qualify the verdict.
- **Empty vs unavailable:** a zero-failure response is a complete empty state; a failed request is unavailable.

## 8. Execution summary semantics

Hopper's backend stores failure fields and diagnosis rows, not per-stage pipeline events. `ExecutionTimeline` (`data-testid="pipeline-execution-summary"`) therefore presents a **Pipeline execution summary** in pipeline order:

- Each stage is tagged `Known` (read directly from a stored field) or `Inferred` (derived from stored data).
- The header states "Derived from stored failure fields · no persisted stage events".
- It never invents stage timestamps, durations or statuses; missing values read `Not assigned`, `Not available`, `Duration not recorded`, `Exit code not recorded`.
- Successful runs, failed runs, missing diagnoses, missing durations and legacy rows are all handled explicitly.

## 9. Log viewer contract

`LogViewer` preserves search, copy, line numbers, evidence highlighting, scroll-to-evidence, inferred severity presentation and optional virtualization above 200 lines (`@tanstack/react-virtual`, unchanged). Each instance generates a unique search input id with `React.useId()`. ERR/WARN tags are labelled `severity inferred` and carry `data-severity-source="inferred"`; they are never treated as backend severity. Empty logs show an explicit empty message; long lines wrap by default or scroll when wrap is off.

## 10. Verification

- Typecheck: `npm run lint` (backend + frontend `tsc --noEmit`).
- Frontend unit tests: `npm --prefix frontend run test` (Vitest; dashboard data, health, LogViewer, ExecutionTimeline, motion primitives, auth, URL state).
- Browser tests: `npm --prefix frontend run test:e2e` (Playwright, production build, desktop + mobile projects), including `a11y.spec.ts` axe-core WCAG A/AA scans and `motion.spec.ts`.
- Visual regression: `frontend/e2e/visual.spec.ts` compares committed baselines in `frontend/e2e/visual.spec.ts-snapshots/` for landing, login, not-found, dashboard dark (desktop + mobile), dashboard light, repository page, activity issue list, failure details, log viewer, and onboarding overlay. Authenticated captures use deterministic fixtures (`e2e/support/app-mocks.ts`), a pinned clock (`page.clock.setFixedTime`) and `reducedMotion: 'reduce'`.
