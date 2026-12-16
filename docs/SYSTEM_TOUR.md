# Hopper Interactive System Tour (`SYSTEM_TOUR.md`)

Hopper ships a **chapter-based, 26-step, user-scoped, database-backed interactive system tour** (`guidanceId: "workspace-tour.v1"`, `guidanceVersion: 4`, `~6 min`) organized into **seven ordered chapters**, plus four targeted feature tours (`github-setup`, `understand-failures`, `first-diagnosis`, `integrations-settings`).

> **v4 (chapter restructure):** the former flat 13-stage tour was reorganized into 7 teaching chapters with expanded copy (what / why / when / what-happens), practical examples, "try it" actions, a chapter overview navigator, skip-chapter navigation, direction-aware animated step transitions, a non-blocking spotlight backdrop, and version-upgrade re-entry. Every capability described in a step is implemented and verified by automated tests — no step markets planned functionality.

---

## 1. Chapters and Steps (`frontend/src/features/onboarding/tourDefinitions.ts`)

The main tour declares an ordered `chapters: TourChapter[]` array. Every step carries a `chapter` id; chapters must be contiguous (verified by `tourDefinitions.test.ts`).

| # | Chapter | Steps | Route(s) | Spotlight targets (`data-tour`) |
|---|---|---|---|---|
| 1 | Welcome to Hopper | 3 | overview | `overview-health`, `overview-trends` |
| 2 | Dashboard & Workspace | 3 | overview | `workspace-selector`, `sidebar-nav`, `overview-health` |
| 3 | Repositories & GitHub | 3 | repositories, integrations | `repo-sync-button`, `repository-list`, `connected-services` |
| 4 | Failure Intelligence | 5 | activity, diagnoses, trends | `activity-feed`, `activity-filters`, `diagnoses-history` ×2, `trends-overview` |
| 5 | Diagnosis & Developer Workflow | 4 | investigations, diagnoses | `diagnose-log`, `diagnose-submit`, `diagnose-result`, `diagnoses-history` |
| 6 | Feedback & Support | 3 | overview | `feedback-button` ×2, `notifications-menu` |
| 7 | Personalization & Productivity | 4 + completion | settings/general, overview | `settings-appearance-card`, `command-palette-button`, `settings-tabs`, `settings-tour-card`, `tour-completion` |

Teaching copy conventions per step:

- `title` — concise and meaningful, never "Click here".
- `body` — answers *what is this / why does it matter / what happens when I interact*, states uncertainty and honest-empty-state semantics explicitly.
- `example` — a one-line practical scenario.
- `action` — an optional "Try it" nudge rendered as an accent line.
- `checkpoint` — optional, non-mutating knowledge check; `Next` never blocks on it.
- `missingTargetHint` — fallback explanation when the spotlight target is not mounted (e.g. mobile drawer, no diagnosis run yet).

Steps may declare `introducedIn: <tourVersion>`. See §5 (version upgrades).

---

## 2. Entry Points (single controller)

All launch points call the same `startTour()` in `OnboardingProvider.tsx` and share one progress state:

1. **New-user auto-welcome** (`WelcomeModal.tsx`) — shown once per user after session/workspace init; respects server records (`GET/PUT /api/onboarding`), 14-day skip suppression, and a per-session prompt cap.
2. **Topbar help button & account menu** (`Topbar.tsx` → `HelpHubModal.tsx`) — restart the tour, reopen the checklist, toggle auto-tips, reset onboarding.
3. **Command palette** (`CommandPalette.tsx`, ⌘K) — "Start / Restart guided tour" action.
4. **Sidebar** — Guided tour entry (`data-testid="sidebar-guided-tour"`).
5. **Settings → General** — "System Tour & Guidance" card (`data-testid="settings-restart-tour"`), status badge, auto-tips toggle.

---

## 3. Spotlight, Animation & Interaction (`TourSpotlightOverlay.tsx`)

**Spotlight & backdrop**
- 4-pane dim backdrop keeps the target visible and **does not block clicks**: users can keep interacting with the rest of the app while the tour is open (`pointer-events-none` on all dim panes).
- Spotlight ring reveals with a fade + a **two-iteration pulse** (`.tour-spotlight-pulse`), then rests. Geometry (`top/left/width/height`) is set per step *without* transitions; only opacity/transform animate.
- After a viewport **resize** the target is re-centered (`scrollIntoView`, instant) before measuring, so the ring never lingers half off-screen. User **scroll** is never hijacked.
- Targets not yet mounted are retried (12 × 120 ms), measured via `ResizeObserver` + settle timers, and fall back to `missingTargetHint` when unavailable (e.g. `diagnose-result` before a diagnosis runs, sidebar targets inside the closed mobile drawer).

**Panel & step transitions**
- Panel entrance: `.tour-panel-enter` (opacity + translateY + scale).
- Step content animates **direction-aware**: forward steps slide in from the right, backward steps from the left (`.tour-content-forward` / `.tour-content-backward`), keyed by step id.
- All tour keyframes live in `frontend/src/styles/globals.css` ("Guided-tour motion") and use the central motion tokens (`--motion-panel`, `--ease-enter`). No animation dependency was added.

**Chapter navigation**
- Chapter eyebrow ("Chapter 3 of 7 · Repositories & GitHub") + segmented chapter progress bar; each segment is a button that jumps to its chapter, with `done / current / todo` states.
- "Chapters" button opens an in-panel **chapter overview navigator** (role group, `aria-current="step"` on the active chapter); Escape closes the navigator before the tour.
- "Skip chapter" jumps to the next chapter's first step; on the final chapter it lands on the completion summary. "Exit" (header X or Escape) persists a `dismissed` record; in-progress progress is checkpointed on every step change.

**Keyboard & screen readers**
- `Escape` closes another open layer's overlay first (command palette, menus) and never closes the tour while another dialog owns focus; otherwise it exits the tour.
- `ArrowRight` / `ArrowLeft` navigate when the target is not an editable field; `Tab` stays trapped within the tour dialog.
- A visually hidden `role="status"` `aria-live="polite"` announcer (`data-testid="tour-announcer"`) reads "Chapter X of Y: … Step N of M: <title>" on every step change.
- Chapter segments expose per-chapter `aria-label`s with completion state; the progress area is keyboard-reachable with visible focus rings.

---

## 4. Persistence & Lifecycle (`OnboardingProvider.tsx`, `lifecycle.ts`)

- Lifecycle records sync via `GET/PUT /api/onboarding` with per-user, per-workspace `localStorage` fallback (`hopper.onboarding.v1.<profileId>.<workspaceId|global>`). No sensitive user or workspace data is written to storage — only guidance ids, versions, statuses and timestamps.
- An in-progress checkpoint (`hopper.onboarding.v1.tour_checkpoint.<profileId>`) is saved on every step change and **resumed after reload** unless the record is completed/skipped/dismissed. Checkpoints are scoped per signed-in account.
- **Version upgrades:** when a stored record shows the tour `completed` at an older `guidance_version`, `computeVersionUpgradeStartIndex()` finds the first step flagged `introducedIn > storedVersion` and auto-opens the tour there **once**, with a "New in this tour" badge on new steps (`enteredViaUpgrade` in the provider). Starting the tour persists the new version, so the upgrade prompt never repeats; users are never forced to replay the whole tour.

---

## 5. Testing

Unit (vitest): `tourDefinitions.test.ts` (chapter contiguity, orphan check, completion-last, upgrade index math) and `lifecycle.test.ts` (26-step definition, checkpoint isolation, checkpoint validity, popover math).

E2E (Playwright, desktop + mobile projects):
- `e2e/onboarding.spec.ts` — full 26-step cross-route walkthrough, checkpoints, completion persistence, mobile bottom sheet, per-user isolation.
- `e2e/tour-chapters.spec.ts` — chapter segments & skip-chapter, chapter overview navigator + Escape precedence, missing-target fallback, non-blocking backdrop with command palette interaction, resize repositioning, reduced-motion collapse, completion restart, checkpoint resume after reload, v3→v4 upgrade re-entry, mobile overflow check.
- `e2e/url-state-and-motion.spec.ts` — live `prefers-reduced-motion` switching during an active tour.
- `e2e/experience-acceptance.spec.ts` — tour discoverable from Sidebar, Topbar account menu, and Command palette.
- `e2e/dashboard-transformation-and-tour.spec.ts` — settings restart path.

Screenshots captured by the specs (desktop chapter step, chapter overview, completion, version-upgrade badge, mobile sheet) land in `frontend/test-results/`.

---

## 6. Adding or updating tour steps (for future developers)

1. Add the step to `TOUR_DEFINITIONS[workspaceTour].steps` with `chapter`, `target`, `route`, teaching copy, and — for new features — `introducedIn: <nextVersion>`.
2. Bump `guidanceVersion` **only** when the change should re-engage users who already completed the previous version; set `introducedIn` on the new steps.
3. Tag the UI element with a stable `data-tour="<target>"` attribute (search `frontend/src` for existing ids first — reuse before adding).
4. Keep chapters contiguous: a chapter's steps must form one consecutive block; `tourDefinitions.test.ts` enforces this.
5. If the target is not always mounted, add `missingTargetHint`.
6. Update the step count in `lifecycle.test.ts`, the route table in `e2e/onboarding.spec.ts`, and this document.
