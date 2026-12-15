# Hopper Interactive System Tour (`SYSTEM_TOUR.md`)

Hopper includes a 13-stage, user-scoped, database-backed interactive system tour (`guidanceId: "workspace-tour.v1"`, `guidanceVersion: 3`, `~4 min`) plus targeted feature walkthroughs (`github-setup`, `understand-failures`, `first-diagnosis`, `integrations-settings`).

---

## 1. Entry Points

1. **New-User Auto-Welcome (`WelcomeModal.tsx`):**
   - Automatically shown on first authenticated visit after session & workspace initialization complete.
   - Displays Hopper's `<HopperMark>` pixel-art grasshopper badge, estimated duration (`~4 min`), 3 core capability cards, `Skip for now`, and `Start guided tour`.
   - Respects server-persisted onboarding records (`GET /api/onboarding`), 14-day skip suppression, and per-user isolation.
2. **Topbar Help Button & Account Menu (`Topbar.tsx` + `HelpHubModal.tsx`):**
   - Persistent `HelpCircle` icon (`data-tour="help-button"`) and `Help & onboarding` item in the user menu open `HelpHubModal`.
   - Allows restarting the 13-stage tour, reopening the Getting Started checklist, toggling automatic feature tips, or safely resetting onboarding prompts.
3. **Settings (`SettingsPage.tsx`):**
   - `Settings → General` (`/app/settings/general`) includes a dedicated **System Tour & Guidance** card (`data-tour="settings-tour-card"`) showing current status (`Completed`, `Skipped`, or `Not started`), an auto-tips toggle, and a `Restart system tour` button (`data-testid="settings-restart-tour"`).

---

## 2. 13-Stage Product Tour (`frontend/src/features/onboarding/tourDefinitions.ts`)

| Stage | ID | Route | Target (`data-tour`) | Focus |
|---|---|---|---|---|
| 1 | `stage-0-welcome` | `/app/overview` | `hopper-logo` | Hopper field console overview |
| 2 | `stage-1-dashboard` | `/app/overview` | `overview-health` | Engineering health KPIs & attention feed |
| 3 | `stage-2-navigation` | `/app/overview` | `sidebar-nav` | Workspace & Manage navigation |
| 4 | `stage-3-workspaces` | `/app/repositories` | `workspace-selector` | Multi-tenant workspace switching |
| 5 | `stage-4-repositories` | `/app/repositories` | `repo-sync-button` / `repository-list` | GitHub repo sync & linkage |
| 6 | `stage-5-pipelines` | `/app/activity` | `activity-feed` | Recorded CI workflow failures |
| 7 | `stage-6-failures` | `/app/diagnoses` | `diagnoses-history` | SHA-256 failure signatures & flakiness |
| 8 | `stage-7-ai-diagnosis` | `/app/investigations` | `diagnose-log` | Secret-scrubbed ad-hoc & signature diagnosis (no auto AI call) |
| 9 | `stage-8-analytics` | `/app/trends` | `trends-overview` | Reliability & flakiness trends |
| 10 | `stage-9-integrations` | `/app/integrations` | `connected-services` | GitHub, Postgres, queue, & AI runtime status |
| 11 | `stage-10-notifications-feedback` | `/app/overview` | `notifications-menu` | Feedback notifications, Help, & Command Palette |
| 12 | `stage-11-settings` | `/app/settings/general` | `settings-tabs` | Profile, Members, Security, Billing, & Tour preferences |
| 13 | `stage-12-completion` | `/app/overview` | `tour-completion` | Context-aware next action (connect repository / open failure investigation / pipeline activity), `Explore dashboard`, `Go to repositories`, and `Restart tour` |

---

## 3. Spotlight, Accessibility & Persistence (`TourSpotlightOverlay.tsx` & `OnboardingProvider.tsx`)

- **4-Pane Spotlight Cutout:** Dims the surrounding viewport while keeping the highlighted target element clickable and unobstructed.
- **Responsive Placement:** Uses `computePopoverPosition` on desktop/tablet and switches to a bottom sheet on viewports `< 640px`.
- **Off-Screen Guard:** Targets clipped outside the viewport (such as inside a closed mobile navigation drawer) cleanly fall back to `missingTargetHint` without drawing an off-screen highlight.
- **Interactive Checkpoints:** Three optional, non-mutating knowledge checks on the connect-repository, failure-signature, and reliability-analytics stages (`Quick check (optional)`). Answers give immediate corrective feedback; `Skip checkpoint` is always available and `Next` never blocks. Checkpoints run no API calls and perform no workspace mutations.
- **Context-Aware Completion:** Stage 12 reads the real workspace repositories, sampled failures, and diagnosis history to pick the next action: `Connect a repository` (no repositories), `Open failure investigation` / `Review diagnosis history` (existing records), or `Explore pipeline activity` (repository connected, no failures yet). It never fabricates sample records and offers `Restart tour` beside the dashboard/repository links.
- **Keyboard Accessibility:** `Escape` closes and checkpoints progress; `ArrowRight` / `ArrowLeft` advance/retreat when focus is not inside `<input>`, `<textarea>`, `<select>`, or `contentEditable` (`isTypingTarget`); `Tab` traps focus inside the active tour dialog.
- **Persistence:** Syncs via `GET /api/onboarding` and `PUT /api/onboarding` with user-scoped `localStorage` fallback and a per-user `localStorage` tour checkpoint (`hopper.onboarding.v1.tour_checkpoint.<userId>`) so one account never resumes another account's in-progress step. `sessionStorage` caps automatic prompts per signed-in user.
