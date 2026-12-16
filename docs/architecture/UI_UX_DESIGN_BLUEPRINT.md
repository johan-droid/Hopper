# Hopper — Principal SaaS Product Design Audit & UI/UX Redesign Blueprint

> **Historical design snapshot:** billing tiers and the former `BillingPage` described below have been removed — Hopper is free and has no billing UI.

> **Document Status:** Authoritative Design & Implementation Blueprint (Planning Phase — No Redesign Code Written)  
> **Repository:** `johan-droid/Hopper`  
> **Baseline Inspected:** `main` (`8677d13`) + `feat/onboarding-and-readiness`  
> **Author:** Principal SaaS Product Designer & UI/UX Architect  
> **Date:** December 5, 2026

---

## 1. Current Design Audit & Shortcomings

### 1.1 Assessment of Commit `8677d13` (`OverviewPage.tsx` & `Chart.tsx`)
Commit `8677d13` improved the Overview by replacing a 4-card metric wall with a health verdict ring, an SVG area chart, a category stacked band, and repeat-signature meters. However, inspecting the rendered application and source code reveals why its visual language still falls short of a mature engineering SaaS product:

1. **Disjointed Brand Identity Across Surfaces**: The public landing page uses a warm crimson/obsidian/emerald palette (`#08090d`, `#10b981`, `#f43f5e`), while the authenticated console uses cool navy/cyan (`--surface-canvas: 10 15 29`, `--accent: 6 182 212`). Users transitioning from `/` or `/login` into `/app/overview` experience a jarring palette shift.
2. **Oversized, Low-Density Health Hero**: `OverviewPage.tsx` dedicates the entire top hero card to a `120px` `HealthRing` + two-sentence verdict beside a stretched `preserveAspectRatio="none"` SVG `AreaChart` (`viewBox="0 0 100 40"`). Because the SVG stretches non-uniformly, gridlines and slopes distort across breakpoints, and no interactive hover inspection (exact date, failure count, commit context) exists.
3. **Weak Signal-to-Noise on Overview**: The Overview mixes a speculative client-side score (`0–100` heuristic in `health.ts`) as the primary focal point while burying actionable items (which repositories failed most recently, which PRs are blocked, which flaky tests need attention).
4. **Sidebar & Topbar Duplication**:
   - Workspace name & type appear in **both** the Sidebar (`#workspace-selector` + `workspace.type`) and the Topbar (`workspace?.name` + `<Badge>{workspace.type}</Badge>`).
   - GitHub sync appears in **both** the Topbar (`Sync GitHub` button) and the Topbar user dropdown (`Sync GitHub Resources`) and `RepositoriesPage` (`Sync with GitHub`).
   - Sidebar footer displays `"Groq + NVIDIA NIM gateway"`, foregrounding third-party AI vendor names in persistent navigation chrome rather than Hopper's own product identity.
5. **Inconsistent Information Density**: `DiagnosesPage` and `ActivityPage` use compact expandable tables, whereas `TrendsPage` reverts to a 4-card `MetricCard` grid (`Recorded events`, `Failed events`, `Pass rate`, `Distinct error categories`) that duplicates Overview concepts without drill-down links.
6. **Honest Gaps Need Cleaner Framing**: `FailureDetailPage` (`/app/failures/:id`), `SettingsPage` (read-only profile), `MembersPage` (no invite endpoint), and `BillingPage` (no org usage endpoint) honestly disclose missing backend endpoints, which is good engineering discipline, but the raw HTTP contract code blocks inside user-facing pages feel like internal dev notes rather than intentional product states.

---

## 2. Competitive SaaS Design Study

| Product | What Makes It Effective | Appropriate for Hopper | Inappropriate for Hopper | Adaptation for Hopper |
|---|---|---|---|---|
| **Linear** | Crisp 1px hairlines, restrained monochrome surfaces, keyboard-first command palette (`⌘K`), high information density without clutter. | Compact sidebar, keyboard shortcuts, inline status pills, crisp typography scale (`13px` body, `11px` metadata). | Ultra-minimalist issue-tracker kanban boards. | Adopt Linear's restrained surface elevation (`canvas` → `raised` → `overlay`) and crisp `1px` hairline rhythm across all failure/signature lists. |
| **Vercel** | Technical clarity, deployment-oriented timeline, sharp monospace commit/branch badges, honest runtime status. | Monospace SHA/branch chips, clean segmented tabs, clear separation of build/runtime telemetry. | Marketing-style giant hero numbers inside operational console pages. | Frame CI runs and workflow failures with Vercel-style commit/branch/duration metadata rows and sharp status dots. |
| **Sentry** | Issue grouping by fingerprint/signature, clear distinction between first-seen/last-seen/events, collapsible stack/log evidence. | Grouping failures by normalized `signatureHash`, showing recurrence counts, PR spread, and inline log context. | Dense multi-column breadcrumbs & SDK-release matrices Hopper doesn't track. | Structure `Overview` and `Investigations` around **Signatures (grouped issues)** + **Occurrences (events)** with inline evidence lines. |
| **Datadog** | Multi-signal operational visibility, synchronized time windows (`7d/14d/30d`), clear color semantics for severity. | Time-window selector (`7d / 14d / 30d`), stacked category breakdown, explicit severity tones. | Overwhelming 20-widget customizable dashboard grids. | Keep a fixed, opinionated 3-tier Overview layout with synchronized time-window filtering. |
| **GitHub** | Repository-first context (`owner/repo`), PR `#number` badges, unified diff presentation, branch pills. | `owner/repo` naming, PR/commit links, monospace diff/log blocks with line numbers. | Full code browser or PR review comment threads. | Render repository and PR references using familiar GitHub-native monospace badges (`main`, `#42`, `a1b2c3d`). |
| **Grafana** | Purposeful time-series charts with clear axes, units, and legends (never decorative sparklines). | Properly scaled SVG charts with axis labels, hover tooltips, and accessible data tables. | Complex PromQL query builders. | Upgrade `Chart.tsx` to preserve aspect ratio on axes/markers, render axis ticks, and support pointer hover inspection. |

---

## 3. Hopper's Visual Direction

Hopper's visual identity should communicate **CI/CD observability, technical precision, failure investigation, and operational trust**.

- **Surface Philosophy**: Matte obsidian/slate surfaces with `1px` hairlines (`rgba(255,255,255,0.08)` dark / `rgba(15,23,42,0.10)` light) instead of heavy drop shadows, blur-heavy glassmorphism, or neon gradients.
- **Brand Restraint**: Remove third-party AI vendor names (`Groq + NVIDIA NIM`) from persistent sidebar chrome; surface AI gateway details only in `Integrations` and diagnosis metadata badges where operationally relevant.
- **No Decorative Fluff**: Every card, chart, and badge must answer a concrete engineering question or enable a real action backed by Hopper's API.

---

## 4. Global Application Shell Blueprint

### 4.1 Sidebar (`240px` expanded / `64px` collapsed on desktop; slide-over drawer `< 768px`)
- **Identity Header (`56px` height)**: Hopper mark + `"Hopper"` wordmark + collapse toggle.
- **Workspace Switcher**: Single authoritative workspace `<select>` with workspace type badge (`personal` / `organization`). *(Remove redundant workspace badge from Topbar.)*
- **Primary Navigation (2 logical groups)**:
  - **Observe & Investigate**: `Overview`, `Repositories`, `Pipeline Activity`, `Investigations`, `Diagnosis History`, `Reliability`.
  - **Configure**: `Integrations`, `Settings` (with sub-tabs for `General`, `Members`, `Security`, `Billing & Usage` — removing duplicate top-level sidebar entries for `Members`, `Security`, `Billing` or keeping them clearly grouped under Settings to reduce sidebar clutter from 11 items to 7–8 high-signal items, while preserving all existing routes!).
- **Sidebar Footer**: Subtle keyboard hint (`⌘K Command palette`) instead of AI vendor branding.

### 4.2 Topbar (`56px` height, sticky)
- **Left**: Mobile nav trigger (`< 768px`) + Current route title / contextual breadcrumb (instead of duplicating the workspace name).
- **Right**:
  1. Command Palette trigger (`Search or jump to… ⌘K`).
  2. Live API Health indicator (`All systems operational` / `Degraded` / `API unreachable`).
  3. Theme toggle (`Dark` / `Light`).
  4. Help & Onboarding button (`?`).
  5. User Account Menu (Avatar + `@login`, with `Sync GitHub Resources`, `Profile settings`, `Help & onboarding`, `Sign out` — consolidating the duplicate `Sync GitHub` topbar button into Repositories/Account menu or keeping a single subtle sync icon).

### 4.3 Main Content Container
- Max width: `1360px`, centered, padding `24px` desktop (`px-6 py-6`), `16px` mobile (`px-4 py-4`).
- Consistent `PageHeader` with `title` (`20px` semibold), concise `description` (`13px` secondary), optional `breadcrumbs`, and right-aligned primary/secondary actions.

---

## 5. Overview Dashboard Information Architecture

The Overview must directly answer 7 engineering questions:
1. **How healthy is the workspace?** → **Health Verdict Strip** (compact horizontal header strip, not a giant 260px card: derived score ring `56px`, verdict sentence, trend delta vs prior window, and `7d / 14d / 30d` toggle).
2. **What is failing & getting worse?** → **Failure Activity Timeline** (full-width or 8-col interactive SVG area/bar chart with axis ticks and hover readout).
3. **What keeps failing repeatedly & which tests are flaky?** → **Top Recurring Signatures & Flakiness Leaderboard** (table/list with signature hash, category badge, occurrence count, and flakiness score meter).
4. **What is the failure mix?** → **Failure Category Distribution** (proportional stacked band with clickable category legend).
5. **What has Hopper diagnosed & what requires attention?** → **Recent Diagnoses & Attention Feed** (latest persisted diagnoses + uninvestigated recent failures with direct links to `Investigations` and `Pipeline Activity`).
6. **What is happening across repositories?** → **Repository Activity Summary** (top active repositories by recorded failure volume with link to `/app/repositories/:id`).

### Section Specifications
| Section | Data Source | Visual Representation | Empty / Loading / Error |
|---|---|---|---|
| **Workspace Health Strip** | `computeHealthSummary({ failures, diagnoses, windowDays })` | Compact `56px` ring + verdict + window toggle | Empty: "No failures recorded in window"; Loading: `Skeleton h-16`; Error: `ErrorState` with retry |
| **Failure Activity Timeline** | `useRepoFailuresQuery` aggregated across workspace repos | Interactive SVG area chart with Y-axis max/mid ticks & day labels | Empty: flat baseline message; Loading: `Skeleton h-44`; Error: inline retry |
| **Recurring Signatures & Flakiness** | `useDiagnosisHistoryQuery` grouped by `signatureHash` | Ranked list with flakiness progress bar (`0–100%`), count, category | Empty: "No signatures yet" + CTA to `Investigations`; Loading: 3 row skeletons |
| **Category Mix** | `diagnoses` grouped by `errorCategory` | Proportional `StackedBand` + inline percentages | Empty: "No diagnoses stored yet" |
| **Recent Failures Requiring Attention** | `failures` sorted by `failedAt DESC` (top 5) | Compact feed rows (`repo`, `branch`, `commitSha`, `exitCode`, `relativeTime`) | Empty: "No recorded CI failures" + GitHub webhook explanation |

---

## 6. Design System Specification

### 6.1 Semantic Color Tokens (Dark Default + Light Parity)
Align the console with Hopper's obsidian/emerald/cyan engineering palette (keeping CSS RGB triplets in `globals.css` so Tailwind opacity modifiers work seamlessly):

| Token | Dark (`rgb`) | Light (`rgb`) | Usage |
|---|---|---|---|
| `--surface-canvas` | `9 11 16` (`#090b10`) | `248 250 252` (`#f8fafc`) | App background |
| `--surface-raised` | `15 18 26` (`#0f121a`) | `255 255 255` (`#ffffff`) | Cards, sidebar, topbar, modals |
| `--surface-overlay` | `22 27 38` (`#161b26`) | `241 245 249` (`#f1f5f9`) | Hover states, dropdowns, table headers |
| `--surface-inset` | `6 8 12` (`#06080c`) | `226 232 240` (`#e2e8f0`) | Inputs, log blocks, code wells |
| `--border-subtle` | `255 255 255` @ `0.08` | `15 23 42` @ `0.10` | `1px` structural hairlines |
| `--text-primary` | `244 246 250` | `15 23 42` | Headings, primary values |
| `--text-secondary` | `148 163 184` | `71 85 105` | Descriptions, secondary labels |
| `--text-muted` | `100 116 139` | `100 116 139` | Metadata, timestamps, axis ticks |
| `--accent` | `16 185 129` (`#10b981` Emerald) or `6 182 212` (`#06b6d4` Cyan) | `5 150 105` / `8 145 178` | Primary CTAs, active nav, focus rings |
| `--success` | `16 185 129` | `5 150 105` | Healthy, passed, verified |
| `--warning` | `245 158 11` | `180 83 9` | Flaky, degraded, server-configured |
| `--danger` | `244 63 94` | `190 18 60` | Failed runs, destructive actions |
| `--info` | `59 130 246` | `37 99 235` | Informational notices |

### 6.2 Typography
- **Primary UI Font**: `Inter`, system-ui, sans-serif (`-webkit-font-smoothing: antialiased`).
- **Monospace Font**: `JetBrains Mono`, monospace (`font-variant-ligatures: none`) for commit SHAs, branch names, exit codes, log lines, and signature hashes.
- **Scale**: Page H1 `20px / 600 / -0.02em`, Card H2 `14px / 600`, Body `13px / 400`, Table/Meta `12px / 400`, Micro/Badge `11px / 500`, Numeric metrics `tabular-nums`.

### 6.3 Spacing, Geometry & Component Inventory
- **Radius**: `6px` (`rounded-md`) inputs/buttons, `8px` (`rounded-lg`) cards/dialogs, `9999px` (`rounded-full`) status pills. No giant `rounded-3xl` cards inside the console.
- **Card Padding**: `px-5 py-4` (`20px / 16px`). Grid gaps: `16px` (`gap-4`).
- **Existing Primitives to Reuse**: `Button`, `IconButton`, `Badge`, `StatusDot`, `Card`, `CardHeader`, `PageHeader`, `EmptyState`, `ErrorState`, `InlineNotice`, `Skeleton`, `DataTable`, `Pagination`, `LogViewer`, `Dialog`, `CommandPalette`, `ToastProvider`.
- **Primitives to Improve**:
  - `Chart.tsx`: Add explicit SVG Y-axis ticks, X-axis date labels, and interactive pointer hover tooltips while retaining `sr-only` data tables.
  - `DataTable.tsx`: Add sticky mobile horizontal scroll indicator / responsive card-row fallback on `< 640px`.

---

## 7. Screen-by-Screen Design Blueprint

| Screen | Purpose & Visual Hierarchy | Components & Data | Empty / Loading / Error / Responsive |
|---|---|---|---|
| **Overview** (`/app/overview`) | Health verdict strip → Timeline + Category Mix → Recurring Signatures + Attention Feed + Repo Activity | `GettingStartedChecklist`, `HealthRing` (compact), `AreaChart`, `StackedBand`, `DataTable` / list | Real empty states linking to GitHub Sync & Investigations; 2-col desktop → 1-col tablet/mobile |
| **Repositories** (`/app/repositories`) | Connected repo inventory, branch defaults, workspace scope, sync action | `PageHeader`, search input, `DataTable<Repository>`, inline workspace link `<Select>` | Empty: "Your workspace has no synchronized repositories yet" + `Sync with GitHub`; mobile hides secondary cols cleanly |
| **Repository Detail** (`/app/repositories/:id`) | Single-repo failure history & active status | `Breadcrumbs`, repo metadata header, `WorkflowFailure` table + inline `LogViewer` | 404/Error recovery back to Repositories |
| **Pipeline Activity** (`/app/activity`) | Filterable per-repo CI event feed + inline log inspection | Repo/range/status/search filters, `DataTable<WorkflowFailure>`, expandable `LogViewer` | Empty: explains GitHub webhook ingestion; mobile stacks filters into 2×2 grid |
| **Failure Details** (`/app/failures/:id`) | Honest deep-link placeholder until `GET /api/failures/:id` is implemented | `Breadcrumbs`, clear explanation, direct links to `Pipeline Activity` & `Investigations`, collapsible developer contract | Never fabricates data; clean 1-col on mobile |
| **Investigations** (`/app/investigations`, `/:signatureId`) | Ad-hoc log diagnosis sandbox + stored signature cross-run inspector | Sample selector, Job/Step inputs, `Textarea` log input, `SecretScrubber` help, structured Diagnosis result card | Clear loading state (`Diagnosing…`), error retry, 2-col split desktop → stacked mobile |
| **Diagnosis History** (`/app/diagnoses`) | Searchable ledger of persisted diagnoses with model/token metadata | Search + category + range filters, expandable diagnosis rows (`rootCauseClues`, `suggestedNextCheck`, `localReproCommand`) | Empty: "You haven't run a diagnosis yet" + CTA to `Investigations` |
| **Reliability Trends** (`/app/trends`) | Derived failure volume per day, category distribution, repo failure ranking | `BarChart`, `DistributionBar`, repo ranking bars (remove redundant top `MetricCard` wall or scope strictly to sampled stats) | Empty chart explanation; 2-col → 1-col |
| **Integrations** (`/app/integrations`) | Honest API runtime health + server/browser integration verification matrix | `api/health` runtime grid, service status list (`Verified`, `Configured server-side`, `Not configured`) | Clear API unreachable error state with retry |
| **Settings** (`/app/settings/*`) | Workspace & profile summary, Members list, Session security, Billing tiers | `SegmentedNav` tabs, key-value `dl` lists, `Sign out of session`, `Billing` tier cards | Honest notices for read-only profile / unimplemented invites / missing org usage endpoint |
| **Authentication** (`/login`, `/signup`) | Focused, high-trust GitHub OAuth sign-in | Centered `Card` over subtle `DotGridBackground`, `Continue with GitHub` (`h-12`), OAuth error recovery | Handles `access_denied`, token exchange states, mobile full-width card |

---

## 8. Responsive Behavior Matrix

| Breakpoint | Sidebar | Topbar | Grids & Tables | Charts & Touch Targets |
|---|---|---|---|---|
| **Desktop (`1440×900`)** | Expanded `240px` fixed | Full labels + search `⌘K` + health label + user `@login` | 2-col / 12-col grids; full table columns | Full axes; `32px`–`36px` desktop controls |
| **Laptop (`1280×800`)** | Expanded `240px` (collapsible to `64px`) | Full labels | 2-col grids; compact padding | Charts `140px–160px` height |
| **Tablet (`768px`)** | Static `64px` collapsed or `240px` toggle | Compact health icon; `@login` truncated | 1-col stacked cards; `hideOnMobile` cols visible | `40px` minimum touch targets |
| **Mobile (`390px`)** | Hidden off-canvas drawer with backdrop | Hamburger + compact `⌘K` icon + Help + Avatar | 1-col stack; tables show primary col + chevron expand; filters wrap cleanly | Mobile bottom-sheet dialogs/tours; `44px` touch targets; zero horizontal overflow |

---

## 9. Interaction & Accessibility Standards (WCAG 2.2 AA)

- **Keyboard Navigation**: Full Tab/Shift+Tab order, `Escape` closes dialogs/popovers/tours, `⌘K`/`Ctrl+K` opens Command Palette.
- **Focus Indicators**: `focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2` across all interactive controls.
- **Contrast**: Minimum `4.5:1` for body/secondary text and `3:1` for UI borders/icons in both Dark and Light themes.
- **Reduced Motion**: Honor `prefers-reduced-motion: reduce` by disabling smooth scroll/transitions on drawers, charts, and tours.
- **Screen Readers**: `sr-only` data tables backing every SVG chart, `aria-live="polite"` for async status/toast/tour announcements, `role="dialog"` + `aria-modal="true"` on modals.
- **Destructive Actions**: Explicit confirmation before resetting onboarding or signing out everywhere.

---

## 10. Phased Implementation Roadmap (9 Stages)

| Stage | Scope | Key Files | Dependencies & Acceptance Criteria |
|---|---|---|---|
| **1. Tokens & App Shell** | Unify dark/light RGB tokens in `globals.css`; deduplicate workspace badge & Sync button in `Sidebar.tsx` / `Topbar.tsx`; remove AI vendor text from sidebar footer | `globals.css`, `Sidebar.tsx`, `Topbar.tsx`, `AppShell.tsx` | `tsc`, visual check at `1440px` & `390px`, zero duplicate workspace/sync chrome |
| **2. Navigation & Primitives** | Refine `primitives.tsx` & `DataTable.tsx` mobile overflow; upgrade `Chart.tsx` with axis ticks & hover readout | `primitives.tsx`, `DataTable.tsx`, `Chart.tsx` | `Chart` unit/snapshot tests pass; `sr-only` tables preserved |
| **3. Overview Dashboard** | Compact Health Verdict Strip, interactive timeline, recurring signatures & attention feed | `OverviewPage.tsx`, `health.ts` | Answers all 7 engineering questions without invented metrics |
| **4. Repositories & Failures** | Polish repo linking UX, failure feed mobile rows, and clean non-dev framing on `FailureDetailPage` | `RepositoriesPage.tsx`, `RepositoryDetailPage.tsx`, `ActivityPage.tsx`, `FailureDetailPage.tsx` | All empty/error states actionable; E2E passes |
| **5. Investigations & Diagnoses** | Polish split diagnosis layout, confidence/evidence clarity, and expandable history rows | `InvestigationPage.tsx`, `DiagnosesPage.tsx` | Ad-hoc diagnosis + signature view tested E2E |
| **6. Trends & Integrations** | Streamline `TrendsPage` (remove redundant metric wall), polish `IntegrationsPage` status badges | `TrendsPage.tsx`, `IntegrationsPage.tsx` | Honest server/browser state labels preserved |
| **7. Settings, Auth & Billing** | Visual alignment across `SettingsLayout`, `SettingsPage`, `MembersPage`, `SecurityPage`, `BillingPage`, `LoginPage` | `features/settings/*`, `features/auth/LoginPage.tsx` | Auth E2E + visual snapshots pass |
| **8. Responsive & A11y Pass** | Audit `1440×900`, `1280×800`, `768px`, `390px`; verify keyboard traps, contrast, reduced motion | All layout & feature components | Zero horizontal overflow at `390px`; WCAG 2.2 AA checks pass |
| **9. Visual Regression & QA** | Update Playwright visual snapshots & run full `lint`, `test`, `test:frontend`, `test:e2e`, `build` | `frontend/e2e/*.spec.ts` | 100% test & build pass across all viewports |

---

## 11. Summary & Next Step

- **Current Design Problems**: Palette mismatch between landing and console, oversized non-interactive Overview health hero, Sidebar/Topbar workspace & sync duplication, third-party AI vendor branding in Sidebar chrome, and redundant metric cards on Trends.
- **Proposed Direction**: Restrained, Linear/Vercel/Sentry-inspired matte engineering console with unified emerald/obsidian/slate tokens, compact health strip, interactive axis-labeled SVG charts, and consolidated navigation.
- **Authorization Gate**: Per planning instructions, **no application code was modified for this redesign**. Awaiting your authorization before executing **Stage 1** of the roadmap.
