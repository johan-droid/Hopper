# Hopper — Frontend / UX / Accessibility Audit

> **Surfaces:** public marketing, authentication, authenticated application shell and 15 routes.
> **Verified in:** Playwright Chromium against the production build at desktop `1440×900` and mobile `390×844`.
> **Not verified:** real devices, screen readers, 1920/1280/1024/768 breakpoints as separate projects, Lighthouse budgets. Automated axe scans now cover login, overview, and settings.

---

## 1. Information architecture

- Public: single landing page with in-page sections (product, capabilities, integrations, pricing, FAQ), `/login`, `/signup`, `/auth`.
- Application: persistent sidebar + topbar, workspace scoped. Primary destinations: Overview, Activity, Diagnoses, Investigations, Repositories, Trends, Integrations, Settings (general, members, billing, security).
- Redirect stubs are correct: `/app` → `overview`, `/app/settings` → `general`.
- No orphan routes: every `app/**/page.tsx` maps to a feature component.

**Resolved (FE-IA-1):** the sidebar exposes 8 destinations, and every authenticated route now has dedicated browser coverage in `route-coverage.spec.ts` (populated, empty, error, sign-out) plus deeper journey specs for settings, billing, members, failures, and telemetry.

## 2. Visual system and hierarchy

- One token set: surfaces, text, borders, motion, layers (`globals.css` + `tailwind.config.js`). Marketing and auth consume the same palette as the dashboard, so accent colour matches on every surface.
- Editorial marketing layout (hairline rhythm, no card grids) is consistent across problem/how-it-works/capabilities/integrations/pricing/FAQ.
- Data-dense app pages use a shared chart component with `sr-only` data tables.
- Typography scale is consistent (`text-4xl/5xl` marketing headings, `text-3xl/4xl` section headings, body `text-sm/base`).
- Typography is self-hosted (`next/font/local`: Inter, JetBrains Mono), so webfont metrics are identical in local, CI and production renders.

**Gap:** the marketing hero previously had no motion and a static illustration; now it has a coordinated sequence and a labelled illustrative demonstration. The visibility of the "illustrative" label is asserted.

## 3. States

| State | Implementation | Verified |
|---|---|---|
| Loading | `Skeleton` primitive; app shell skeleton during auth resolution | app-shell + shared usage |
| Empty | `EmptyState` primitive with action | shared usage |
| Error | `ErrorState` + toast; API errors parsed from the envelope | shared usage |
| Saving | button busy state + toast | settings/billing (code) |
| Auth | idle / redirecting / exchanging / error | ✅ `auth.spec.ts` |
| Offline/health degraded | `/api/health` surfaced on Integrations | route coverage + code |

## 4. Accessibility review (WCAG 2.2 AA target)

### Verified in code and/or browser

| Item | Evidence |
|---|---|
| Document language | `<html lang="en">` |
| Skip link | `AppShell` renders "Skip to content" as `sr-only focus:not-sr-only`, positioned at the modal layer |
| Focus visibility | global `:focus-visible` ring in `globals.css` |
| Dialog semantics | role/`aria-modal`, labelled by title, focus trap, Escape, focus restore, scroll lock (`motion.spec.ts`) |
| Dropdown semantics | `aria-expanded`, `aria-haspopup`, Escape, outside click, focus restore |
| Command palette | listbox semantics, keyboard navigation, Escape, focus restore |
| FAQ accordion | `aria-expanded` + `aria-controls` + labelled region; Enter/Space operable (`marketing.spec.ts`) |
| Mobile nav | `aria-expanded`/`aria-controls`, accessible name toggles, Escape + focus restore (`marketing.spec.ts`) |
| Charts | `sr-only` table alternative |
| Icons | decorative icons `aria-hidden`; icon-only buttons have labels |
| Reduced motion | spatial transitions removed, content visible and operable (`marketing`, `auth`, `motion` specs) |
| Live regions | auth error uses `role="alert"`; toasts announce |
| Touch targets | primary CTAs ≥ 40 px; mobile drawer rows ≥ 44 px |

### Open accessibility gaps

| ID | Gap | Impact | Recommendation |
|---|---|---|---|
| A11Y-01 | ~~No automated axe/WCAG scan in CI~~ | **Resolved** — `@axe-core/playwright` + `a11y.spec.ts` scan login, overview, settings | keep extending to new routes |
| A11Y-02 | Contrast is not measured programmatically | possible AA misses in muted text on raised surfaces | run a contrast check over tokens; document ratios |
| A11Y-03 | No screen-reader manual pass | SR flow unverified | one NVDA/VoiceOver pass on login + dialog + tour |
| A11Y-04 | Only 2 viewport projects | tablet/1280 layouts unverified | add 768×1024 and 1280×800 projects |
| A11Y-05 | Charts rely on colour for category bands | colour-vision users lose the distinction | add pattern/label encoding |
| A11Y-06 | Onboarding spotlight does not re-evaluate reduced motion mid-tour | minor | listen to the media query change |

## 5. Responsive behaviour

- Desktop: sidebar rail 240 px expanded / 72 px collapsed.
- Mobile: sidebar becomes a drawer with scrim; marketing nav becomes a header drawer.
- Verified at 390×844 and 1440×900 only.
- **Not verified:** 1920×1080, 1280×800, 1024×768, 768×1024. The assignment asks for screenshots at these sizes; only two projects are configured in `playwright.config.ts`.

## 6. Interaction feedback

- Hover/press: 100–160 ms opacity/scale on buttons, pricing plans, capability rows, integration chips.
- Route changes animate content only; the shell stays stable.
- No action waits for an animation: forms submit immediately, OAuth navigates immediately.
- Toasts auto-dismiss independently of their animation.

## 7. Motion

Full component-by-component classification is in `docs/design/MOTION_IMPLEMENTATION_AUDIT.md`; the token system and contracts are in `docs/design/HOPPER_MOTION_SYSTEM.md`; commands and results are in `docs/design/MOTION_VERIFICATION_REPORT.md`.

## 8. UX findings

| ID | Finding | Severity | Status |
|---|---|---|---|
| UX-01 | Activity, investigations, trends, integrations, repository detail and security settings lacked dedicated browser verification | Medium | **Resolved** — `route-coverage.spec.ts` |
| UX-02 | Onboarding cannot complete a real GitHub App install in a test environment | Medium | Blocked by credentials (expected) |
| UX-03 | Marketing hero demonstration is illustrative — clearly labelled and asserted | — | Resolved |
| UX-04 | No dark/light toggle on marketing (fixed dark theme) | Informational | Accepted |
| UX-05 | No global search beyond the command palette | Low | Accepted |

## 9. Verdict

**M3 → M4 (Controlled → Production-ready on the frontend dimension).** The interface is coherent, keyboard-operable, reduced-motion safe, route-covered, and axe-scanned on key surfaces; floating layers have correct focus/scroll behaviour. It is not fully M4 because contrast is not measured programmatically, there is no screen-reader pass, responsive coverage is two viewports, and list filters are not URL state.
