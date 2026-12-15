# Hopper Accessibility Assurance (`ACCESSIBILITY_ASSURANCE.md`)

**Checkpoint:** `M4-12`  
**Target Standard:** WCAG 2.2 Level AA  
**Status:** Automated Axe + Keyboard + Reduced-Motion Gates **VERIFIED**; Manual Screen-Reader Walkthrough **BLOCKED (headless Linux environment)**

---

## 1. Automated Verification Coverage

- **Axe Scans (`frontend/e2e/a11y.spec.ts`):** Runs `@axe-core/playwright` against `/login`, `/app/overview`, and `/app/settings/general` on both `desktop` (`1440×900`) and `mobile` (`390×844`) projects with zero serious/critical violations.
- **Keyboard & Focus Management:**
  - `Dialog.tsx` and `NativeModal.tsx` trap focus, close on `Escape`, lock body scroll cleanly, and restore focus to the trigger element.
  - `TourSpotlightOverlay.tsx` guards `ArrowLeft`/`ArrowRight` when focused inside `<input>`, `<textarea>`, `<select>`, or `contentEditable` (`isTypingTarget`), traps `Tab` inside the active dialog, and supports dynamic `prefers-reduced-motion: reduce` switching.
- **Semantic Structure & Chart Alternatives:**
  - `DataTable.tsx` uses proper `<table>`, `<thead>`, `<th scope="col">`, and `aria-sort` attributes (`SortHeader`).
  - `Chart.tsx` provides screen-reader-accessible `sr-only` data tables alongside SVG visualizations.
  - Forms use explicit `<label htmlFor>`, `aria-invalid`, `aria-describedby`, and `role="alert"` / `aria-live="polite"` error/status regions.

---

## 2. Manual Screen-Reader Testing

- **Status:** **BLOCKED** — No desktop VoiceOver, NVDA, or JAWS screen-reader environment is available in this headless Linux workspace. Do not claim manual screen-reader testing passed until executed by an operator in a desktop AT environment.
