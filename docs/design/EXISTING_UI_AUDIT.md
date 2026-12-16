# Existing UI Audit — Hopper Frontend

> **Historical snapshot:** the former Billing page described here has been removed — Hopper is free and has no billing UI.

> Authored during the UI/UX transformation engagement. Every statement below is
> grounded in reading the actual source files listed, the committed e2e suite,
> and a baseline test run (`npm run test:frontend` → 52/52 passing on
> `main` @ `23148d3`). The "before" state described in §4 is the code as it
> stood at that commit; §8 records what changed on
> `feat/ui-ux-transformation`. The production screenshots supplied with the
> brief were not stored in this repository, so `screenshots/before/` is empty —
> see `screenshots/README.md`.

## 1. What was inspected

| Area | Files |
| --- | --- |
| Shell | `frontend/src/components/layout/{AppShell,Sidebar,Topbar,RouteErrorBoundary}.tsx` |
| Design tokens | `frontend/src/styles/globals.css`, `frontend/tailwind.config.js` |
| Primitives | `frontend/src/components/ui/{primitives,feedback,DataTable,Chart,Dialog,CommandPalette,LogViewer,DotGridBackground,WorkflowVisualizer}.tsx` |
| Routes | `frontend/app/**` (Next.js App Router) → `frontend/src/features/**` |
| Screens | Overview, Repositories (+ detail), Pipeline Activity, Investigations (+ signature), Diagnosis History, Reliability (trends), Integrations, Settings (general/members/security/billing), Landing, Login |
| Onboarding | `frontend/src/features/onboarding/*` (provider, checklist, tours, welcome modal, help hub) |
| State/data | `frontend/src/api/{client,hooks,schema}.ts`, `frontend/src/store/useAppStore.ts`, `frontend/src/features/workspace/WorkspaceProvider.tsx` |
| Tests | `frontend/e2e/*` (Playwright: app-shell, onboarding, public-routes, visual), 6 vitest suites |

## 2. Architecture findings

1. **The live application is Next.js** (`next build`, Turbopack) with
   `frontend/app/**` route files that mount feature components from
   `frontend/src/features/**`. A Vite config and `src/app/App.tsx` remain in
   the tree but the production bundle is Next.js; `react-router-dom` is aliased
   to a compat shim (`src/lib/router-compat.tsx`) so feature code can keep using
   router hooks. **This works and is preserved — do not "fix" it.**
2. **Design tokens already exist** (`globals.css`): CSS-variable surfaces
   (`canvas/raised/overlay/inset`), text tiers (`primary/secondary/muted`),
   hairline borders, semantic tones (`success/warning/danger/info`), radii,
   one shadow, motion durations, and a `prefers-reduced-motion` kill switch.
   The Tailwind theme maps all of it. Stragglers exist but are rare.
3. **A prior redesign pass already shipped** (commits `8677d13`, `6c68c84`):
   the Overview is health-led, the onboarding system is stateful and honest,
   loading/empty/error states exist on every screen. The production screenshots
   predate this. The remaining gaps are refinement, not construction.

## 3. What already works (preserve)

- Honest data: every metric card renders "Unavailable" with a reason instead of
  a fabricated number; the Billing page states outright that usage meters are
  not exposed yet; Integrations refuses to show server-side-only services as
  "connected". This is rare and valuable — keep it.
- Loading (`Skeleton`), empty (`EmptyState` with next action), and error
  (`ErrorState` with retry) states on essentially every screen.
- Accessibility groundwork: skip link, focus-visible ring, `sr-only` table
  captions + data tables behind every chart, `aria-pressed`/`aria-expanded`
  where needed, reduced-motion handling, tabular numerals.
- Workspace scoping: every query is keyed by workspace id and enforced
  server-side; the UI says so instead of implying client-side security.
- Command palette (⌘K) with real navigation; responsive drawer nav; sidebar
  collapse; dark/light/system theme.

## 4. Prioritized problems

### P1 — Primary screens lack hierarchy and density

1. **Overview** (`OverviewPage.tsx`): the "Repeat offenders" card sits alone in
   a `grid lg:grid-cols-2` with no second column — a wasted half-width row and
   an odd gap. The Getting Started checklist renders full-width above the
   health strip, so onboarding still dominates the first paint. The health
   strip and the activity chart don't share a visual rhythm. There is no
   "recent activity" beyond failures.
2. **Repositories** (`RepositoriesPage.tsx`): still fundamentally a database
   list — a narrow single Card, repeated green "Active" badges on every row,
   `max-w-[1400px]` shell leaves the table floating in whitespace, no sorting,
   no pagination, rows are not clickable (only the name link), and the
   "Added" date is the least interesting column while owner/org is implicit in
   `full_name`. Search exists but nothing else.
3. **Shell width**: `main` is capped at `1400px`; at 1920×1080 a lot of screen
   is dead margin while tables are cramped. The cap is fine for prose pages but
   data-heavy pages (Repositories, Activity, Diagnoses) should breathe wider.

### P2 — Visual identity is under-specified

4. **Typography scale is flat**: page titles are `text-xl`, section headers
   `text-sm`, everything else 11–12px. On a 1440px display the hierarchy
   barely reads; metrics are the only large type. No display scale for
   primary metrics, no uppercase/mono discipline beyond ad-hoc choices.
5. **Green accent overuse**: accent = success = same green. Active nav,
   primary buttons, "Active" badges, links, health ring all share one color,
   so "healthy" and "clickable" look identical. Semantic tokens exist but the
   *interactive* voice and the *status* voice need separation.
6. **Focus/hover feedback is inconsistent**: some buttons have transitions,
   table rows only when clickable, the topbar search has no focus ring class,
   and several hover states jump with no duration.

### P3 — Interaction gaps

7. **No page-transition or entry motion**; panels pop. Dropdowns (user menu)
   appear instantly. Toasts appear instantly. All acceptable but flat;
   reduced-motion-safe transitions would add perceived quality cheaply.
8. **Tables**: sortable headers nowhere; repositories list unpaginated;
   row focus rings inconsistent.
9. **Command palette**: fine functionally; could show route groups better and
   remember nothing. Low priority.

### P4 — Accessibility

10. Mostly strong. Gaps: color-only status on some badges (text label usually
    present — verify per case); `aria-live` for async refresh results is
    implicit; mobile drawer traps no focus (esc closes via scrim only);
    touch targets on some `h-7` controls are borderline at 390×844.

### P5 — Responsiveness

11. Desktop layouts collapse to single column below `lg` — serviceable, but
    tables switch to hiding columns only; card grids on settings/billing
    handle 390px well. Verified visually in Stage 6; Playwright already runs
    a 390×844 project.

## 5. Duplicated vs shared components

- **Shared (good):** primitives, feedback, DataTable, Chart, Dialog,
  CommandPalette, PageHeader usage across all features.
- **Duplicated:** per-page filter `<input>`/`<Select>` styling blocks
  (Activity, Diagnoses, Repositories hand-roll the same markup);
  sync-GitHub mutation logic exists in both `Topbar` and `RepositoriesPage`;
  `InlineNotice` vs `EmptyState` overlap in a couple of places.

## 6. Screens on real data vs mocked

All app screens consume live API hooks (`frontend/src/api/hooks.ts`). **No
screen uses placeholder data.** The e2e suite deliberately stubs `/api/**`
because it tests rendering, not data. The only static content in the product
area is the Billing tier table (published pricing, appropriate).

## 7. Design decisions worth keeping

- "Shape first, numbers only where they earn their place" (Overview copy) —
  keep this as the product's information-design thesis.
- Honest-unavailable pattern (`MetricCard.unavailableReason`).
- Dependency-free SVG charts with screen-reader tables.
- The restrained surface elevation model (4 surfaces + hairline borders).

## 8. Resolution log (branch `feat/ui-ux-transformation`)

Status of every problem in §4 after the implementation pass. "Verified" means
observed in a fresh build served by `next start` and captured in
`screenshots/after/`.

| # | Problem | Resolution |
| --- | --- | --- |
| P1.1 | Overview: lone "Repeat offenders" card in a 2-col grid; checklist above the health strip; no recent activity | Overview is now health strip → activity chart + category mix → **Recent failures table (8/12 cols) beside Repeat offenders (4/12)** → checklist last, collapsed to a single strip. "Updated <relative>" added to the verdict; the activity card states how many repositories were sampled. Verified at 1920/1440/1280/1024/768/390. |
| P1.2 | Repositories: database list, repeated green badges, no sort/pagination/row click, owner implicit | Shared `SearchInput`; sortable Repository / Default branch / State / Added headers (`SortHeader` + `aria-sort`); 12-row pagination with `1–12 of 34`; whole-row click + keyboard activation; owner rendered as a secondary line; per-row `Active` badge replaced by `StatusDot` + text; workspace shown as plain text except exceptional states. Verified at 1024 and 390. |
| P1.3 | Shell capped at 1400px | `AppShell` main is now `max-w-[1600px]`; data pages use the extra width (see 1920 captures). |
| P2.4 | Flat type scale (page titles `text-xl`) | `PageHeader` title is `text-2xl tracking-tight`; hierarchy documented in the design system §3. |
| P2.5 | Accent = success = same green everywhere | Healthy/active rows and the repository workspace column now use `StatusDot`/neutral text; green pills are reserved for interactive or genuinely notable states. Accent remains the interactive voice. |
| P2.6 | Inconsistent focus/hover | Table rows, sort headers, nav items and the search input share the token-driven transition and focus-visible ring; the topbar search is a real button with a label. |
| P3.7 | No entry motion | Route changes fade+rise (`page-enter`, `--motion-base`); the global `prefers-reduced-motion` rule collapses it. |
| P3.8 | No sortable headers / pagination | `SortHeader` added to `ui/DataTable.tsx` and used on Repositories; pagination is shared by Repositories, Activity, Diagnoses and repository detail. |
| P4.10 | Mobile drawer focus/Escape; color-only status; small touch targets | Drawer closes on Escape and is `inert`/`aria-hidden` while off-canvas; `CardHeader` actions wrap instead of overflowing at 390px; badges never wrap mid-label; every status carries a text label. |
| P4 (responsive) | Tables clipped at 1024 and 390 | Overview's failures/offenders row stacks until `xl`; Activity filters wrap at 390; repository detail shows Workflow/job first on mobile; no horizontal document overflow detected at any of the six viewports. |

Deliberately **not** changed: the router-compat shim, the Next.js App Router
layout, the honest-unavailable pattern, dependency-free charts, and the
workspace-scoping model.


## 9. Layered-interface transformation (December 5, 2026)

A second pass rebuilt the visual system on top of the resolved audit: the
product now has an explicit depth ladder rather than a set of flat panels.

| Change | Where | Evidence |
| --- | --- | --- |
| Surface ladder `canvas → base → raised → overlay → inset`, plus a `glass` surface | `globals.css` `:root` / `.light`, `tailwind.config.js` | `docs/design/HOPPER_DESIGN_SYSTEM.md` §2 |
| Four text ranks (`ink`, `-secondary`, `-muted`, `-faint`) so eyebrows/table headers can recede without failing contrast | tokens + `tracking-eyebrow` scale | design system §2–§3 |
| Elevation tokens `e1–e4` + `shadow-glow-accent`; surfaces carry a vertical sheen | `.surface`, `.surface-focus`, `.surface-elevated`, `.surface-floating`, `.surface-inset` | design system §2, §5 |
| Layer 0 ambient environment: two accent pools, masked 64px grid, vignette, inside an `isolate` shell at `-z-10` | `components/layout/AppShell.tsx` | screenshots `overview-*`, `signature-*`, `login-*` |
| Structure layer: sidebar on `base`, glass topbar with a workspace → page trail | `Sidebar.tsx`, `Topbar.tsx` | screenshots `overview-1440`, `interaction-mobile-nav-390` |
| `Card` variants (`default`/`elevated`/`focus`/`glass`) so information types stop sharing one style | `ui/primitives.tsx`, used across every route | screenshots `overview-1440`, `signature-1440` |
| Overview rebuilt around one Layer 3 verdict surface, a derived "what needs attention" list, then elevated trend panels | `features/overview/OverviewPage.tsx` | screenshots `overview-*` |
| Diagnosis workspace: provenance strip (AI hypothesis vs deterministic rules), root cause, then evidence + next checks side by side | `features/investigations/InvestigationPage.tsx` | screenshots `investigations-1440`, `signature-1440` |
| Floating surfaces unified on `.surface-floating` (blur + `shadow-e4`) with correct scrim, focus and dismissal | `ui/Dialog.tsx`, `ui/motion.tsx`, `ui/feedback.tsx` | screenshot `interaction-command-palette-1440`, `interaction-user-menu-1440` |
| Marketing hero and auth screen rebuilt on the brand gradient with the ambient environment | `landing/hero.tsx`, `AuthScreen.tsx` | screenshots `landing-1440`, `login-1440` |
| Route-level eyebrows for hierarchy consistency | every `PageHeader` consumer | screenshots per route |

Preserved deliberately: all API calls and query keys, workspace scoping, the
honest-unavailable pattern, fixture-free rendering (no fabricated data),
dependency-free charts and their sr-only tables, the router-compat shim, and the
existing motion tokens (no animation library was added).

One `tailwind.config.js` defect was found and fixed as part of the work: the
`content` globs never included `app/`, so utilities used only by the App Router
routes were being purged.

`--accent` was left at emerald `#10B981` because
`e2e/marketing.spec.ts` guards that marketing and auth inherit the dashboard
token; the new identity comes from depth, typography and the `accent-bright` /
`signal` pair rather than from changing the brand hue.
