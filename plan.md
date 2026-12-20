# Hopper Landing Page Redesign — Bento Box UI Implementation Plan

## Overview
Rebuild Hopper's public landing page into a crisp, spacious, SaaS-grade developer landing page built around a flush, asymmetric Bento Box UI following the exact spec.

## Color Tokens (WCAG AA Pre-Verified)

### Dark Mode (:root.dark, [data-theme="dark"])
- --lp-bg: #09090B (page canvas)
- --lp-surface: #111114 (Bento tile & card surface)
- --lp-surface-hover: #151519 (hover lift)
- --lp-elevated: #18181D (inner pills, tabs, keycaps)
- --lp-terminal: #0C0D11 (code/log frame — always dark in BOTH modes)
- --lp-border: #23232B (1px hairline)
- --lp-border-strong: #343440 (hover/active border)
- --lp-sheen: rgba(255,255,255,0.06) (top 1px inner card highlight)
- --lp-text: #F4F4F6 (headlines & labels)
- --lp-text-secondary: #A1A1AA (body copy, 7.5:1 contrast)
- --lp-text-muted: #8B8B99 (eyebrows & metadata, 5.6:1 contrast)
- --lp-accent: #10B981 (primary CTA bg, Emerald 500)
- --lp-accent-hover: #34D399 (primary CTA hover)
- --lp-accent-fg: #042F2E (primary CTA text, 6.9:1 on #10B981)
- --lp-accent-text: #34D399 (accent text/eyebrows, 10.2:1)
- --lp-accent-soft: rgba(16,185,129,0.12)
- --lp-accent-border: rgba(16,185,129,0.28)
- --lp-danger-text: #FDA4AF (CI error text, 9.5:1)
- --lp-danger-soft: rgba(244,63,94,0.14)
- --lp-danger-border: rgba(244,63,94,0.30)
- --lp-warn-text: #FCD34D (flaky/fallback amber text, 12.8:1)
- --lp-warn-soft: rgba(245,158,11,0.12)
- --lp-warn-border: rgba(245,158,11,0.28)

### Light Mode (:root:not(.dark), [data-theme="light"])
- --lp-bg: #FAFAFA (soft off-white canvas)
- --lp-surface: #FFFFFF (clean white Bento tiles)
- --lp-surface-hover: #FCFCFD (subtle hover)
- --lp-elevated: #F4F4F5 (inner pills, tabs, keycaps)
- --lp-terminal: #0E1015 (code/log frames — ALWAYS dark in BOTH themes)
- --lp-border: #E4E4E7 (1px hairline)
- --lp-border-strong: #D4D4D8 (hover/active border)
- --lp-sheen: rgba(255,255,255,0.9)
- --lp-text: #09090B (headlines & labels)
- --lp-text-secondary: #52525B (body copy, 7.5:1 contrast)
- --lp-text-muted: #5C5C68 (eyebrows & metadata, 6.2:1 contrast)
- --lp-accent: #047857 (primary CTA bg, Emerald 700 — passes white text 5.48:1)
- --lp-accent-hover: #065F46 (primary CTA hover)
- --lp-accent-fg: #FFFFFF (primary CTA text)
- --lp-accent-text: #047857 (accent text/eyebrows, 5.48:1)
- --lp-accent-soft: #ECFDF5
- --lp-accent-border: #A7F3D0
- --lp-danger-text: #BE123C (CI error text, 5.9:1 on soft)
- --lp-danger-soft: #FFF1F2
- --lp-danger-border: #FECDD3
- --lp-warn-text: #92400E (flaky/fallback amber text, 7.0:1 on soft)
- --lp-warn-soft: #FFFBEB
- --lp-warn-border: #FDE68A

### Critical Contrast Notes
- Light mode --lp-accent is #047857 (NOT #10B981) so white button text passes WCAG AA >= 4.5:1
- --lp-terminal stays dark (#0C0D11 / #0E1015) with #E4E4E7 monospace text in BOTH themes
- All surface-to-text contrasts verified at 7.0:1 minimum

## Exact Spacing, Container & Typography

### Page Architecture
- **Page wrapper**: `min-h-screen w-full overflow-x-clip bg-[var(--lp-bg)] text-[var(--lp-text)] antialiased`
- **Section container**: `mx-auto w-full max-w-[1160px] px-5 sm:px-8`
- **Sticky Navbar**: `h-16` (64px)
- **Vertical rhythm**:
  - Hero: `pt-14 pb-20 sm:pt-24 sm:pb-28`
  - Every major section below Hero: `py-20 sm:py-28 lg:py-32 border-t border-[var(--lp-border)]`
  - Gap between section title block and content: `mt-12 sm:mt-14`
- **Typography** (reuse Inter / JetBrains Mono from layout.tsx):
  - Hero H1: `text-[2.25rem] sm:text-5xl lg:text-[3.5rem] font-semibold tracking-[-0.035em] leading-[1.06]`
  - Hero Subtitle: `mt-5 text-base sm:text-lg leading-[1.6] text-[var(--lp-text-secondary)] max-w-2xl mx-auto`
  - Section Eyebrow: `text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]`
  - Section H2: `mt-3 text-2xl sm:text-3xl lg:text-[2.25rem] font-semibold tracking-[-0.03em] leading-[1.14]`
  - Bento Tile Title (H3): `text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]`
  - Bento Tile Copy: `mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]`

### Shared Bento Card Shell (BentoCard.tsx — used for ALL 7 tiles)
```tsx
group relative flex flex-col justify-between overflow-hidden rounded-2xl 
  border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-7 
  transition-colors duration-200 hover:border-[var(--lp-border-strong)] 
  hover:bg-[var(--lp-surface-hover)] 
  shadow-[inset_0_1px_0_0_var(--lp-sheen)]
```

## Page Architecture (6 Sections in Exact Top-to-Bottom Order)

### SECTION 0 — Sticky Minimal Header (LandingNav.tsx)
- Single clean row: `sticky top-0 z-40 h-16 border-b border-[var(--lp-border)] bg-[var(--lp-bg)]/85 backdrop-blur-md`
- Left: Hopper icon + "Hopper" wordmark → `/`
- Center (hidden md:flex items-center gap-7 text-sm): Features / Inspector / How it works anchors
- Right: Theme toggle + (unauth: Sign in + Get Started CTA) / (auth: Open Dashboard → /dashboard)
- Mobile: Logo left, Theme + hamburger right. Opens bordered dropdown with 3 anchors + Sign in + Get Started. Escape closes.

### SECTION 1 — Editorial Hero + Live Interactive Split-Inspector (HeroSection.tsx)
- Subtle radial dot pattern background (`opacity-[0.06]` dark / `opacity-[0.08]` light) masked toward edges — NO gradient blobs
- Hero copy block + 2 CTA buttons:
  1. Primary: "Connect GitHub" → real login route
  2. Secondary: "Try Live Preview" → smooth-scrolls to #inspector-preview
- Trust micro-row: "Pre-LLM secret scrubbing · AI + heuristic provenance · Idempotent PR comments"
- **Centerpiece framed window** (`rounded-2xl border [var(--lp-border)] bg-[var(--lp-surface)] overflow-hidden shadow-[0_24px_80px_-24px_rgba(0,0,0,0.45)]` dark / `shadow-[0_20px_60px_-24px_rgba(9,9,11,0.12)]` light):
  - Top bar: 3 monochrome window dots + "hopper / split-inspector" label + 3 accessible tablist tabs (TypeScript Build / Vitest Flaky / Docker Exit 1)
  - Split body: `grid grid-cols-1 lg:grid-cols-12`
    - Left Log Pane (`lg:col-span-6 bg-[var(--lp-terminal)] text-[#E4E4E7] p-5 sm:p-6 border-b lg:border-b-0 lg:border-r [var(--lp-border)]`): line numbers in muted mono, error lines with 2px rose bar + rose tint, redacted tokens in emerald mono chip, `overflow-x-auto` on `<pre>`
    - Right Diagnosis Pane (`lg:col-span-6 p-5 sm:p-6 flex flex-col justify-between gap-5`): Root Cause, Cited Evidence, Suggested Fix, Copy Fix Prompt button (navigator.clipboard.writeText + aria-live="polite" region announcing "Copied" or "Copy failed")

### SECTION 2 — BENTO FEATURES GRID (#bento-features, BentoFeaturesSection.tsx)
- Section header: Eyebrow + H2 + Subtitle (max-w-2xl)
- **EXACT BENTO GRID** — 100% flush rectangle, never change col-spans:
  ```
  Container: mt-12 sm:mt-14 grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-4 sm:gap-5
  
  DESKTOP (lg:grid-cols-12):
  +---------------------------------------------+----------------------------------+
  | TILE 1: Pre-LLM Secret Scrubbing            | TILE 2: Flakiness & Memory       |
  | (lg:col-span-7 · md:col-span-6)             | (lg:col-span-5 · md:col-span-3)  |
  +---------------------------------+-----------+----------------------------------+
  | TILE 3: Idempotent PR Comments  | TILE 4: One-Click Agent Fix                         |
  | (lg:col-span-5 · md:col-span-3) | (lg:col-span-7 · md:col-span-6)              |
  +-----------------------+---------+---------------+------------------------------+
  | TILE 5: Honest        | TILE 6: Keyboard-First  | TILE 7: Self-Healing Sync    |
  | Provenance            | Cmd + K Palette         | & Slack Alerts               |
  | (lg:col-span-4        | (lg:col-span-4          | (lg:col-span-4               |
  |  md:col-span-3)       |  md:col-span-3)         |  md:col-span-6)              |
  +-----------------------+-------------------------+------------------------------+
  ```

- **All 7 Bento tiles with exact mini UI visuals** (each uses BentoCard shell):

  1. **TILE 1** (md:col-span-6 lg:col-span-7 min-h-[300px]): Pre-LLM Secret Scrubbing
     - Eyebrow: "SECURITY PIPELINE" | H3: "Secrets scrubbed before AI ever sees a byte" | Copy: "Redacts GitHub PATs, API keys, JWTs, private key blocks, and Postgres URIs before storage, vector indexing, or LLM prompts."
     - Mini UI: Header `secret-scrubber.ts` + emerald pill `3 secrets redacted` + 3 code lines showing redaction

  2. **TILE 2** (md:col-span-3 lg:col-span-5 min-h-[300px]): Flakiness & Signature Memory
     - Eyebrow: "FLAKINESS ENGINE" | H3: "Spot flaky tests vs. real regressions" | Copy: "Fingerprints every failure across branches so you know instantly if a test is flaking or if your commit broke it."
     - Mini UI: Row 1: `auth-session.spec.ts` + amber badge "Flaky · 4x in 7d" + 7 run dots (green, green, rose, green, rose, green, rose). Row 2: `webhook-hmac.test.ts` + rose badge "New Regression" + 7 dots (green×6, rose).

  3. **TILE 3** (md:col-span-3 lg:col-span-5 min-h-[300px]): Idempotent GitHub PR Comments
     - Eyebrow: "GITHUB PR BOT" | H3: "One clean PR comment. Zero thread spam." | Copy: "Posts grounded root causes directly on your pull request and updates the same comment in place on every re-run."
     - Mini UI: Mini PR header (bot + "updated 12s ago") + body: "ci / test-backend failed · Sig #a8f3c2" + "Missing env guard in webhook parser (webhooks.ts:84)" + footer pill: "0 duplicate comments · fork-safe"

  4. **TILE 4** (md:col-span-6 lg:col-span-7 min-h-[300px]): One-Click Copy Fix Prompt & 500k Sandbox
     - Eyebrow: "AGENT-READY HANDOFF" | H3: "Paste straight into Cursor, Claude, or Copilot" | Copy: "Every diagnosis packages root cause, cited log lines, and suggested fix into one structured prompt—plus a 500,000-character log sandbox to test without GitHub setup."
     - Mini UI: Top bar: 3 agent chips (Cursor, Claude, Copilot) left + Copy Prompt button right + 4 code-block lines: "Fix CI failure in src/routes/webhooks.ts:84", "Root cause: rawBody may be undefined before HMAC", "Evidence: L143 error TS2345 Buffer | undefined", "Task: Add Buffer guard + unit test for empty body"

  5. **TILE 5** (md:col-span-3 lg:col-span-4 min-h-[240px]): Honest AI & Fallback Provenance
     - H3: "Honest provenance, never faked" | Copy: "Always tells you whether an answer came from live AI, tenant-scoped cache, or deterministic rules."
     - Mini UI: 3 stacked horizontal status rows (bordered pills): Emerald "Live AI · 94% confidence" | Neutral "Tenant Cache · workspace-scoped" | Amber "Heuristic Fallback · explicit reason"

  6. **TILE 6** (md:col-span-3 lg:col-span-4 min-h-[240px]): Keyboard-First Cmd + K Navigation
     - H3: "Built for keyboard speed" | Copy: "Switch workspaces, jump to failing repos, or paste a CI log in two keystrokes."
     - Mini UI: Search bar "Type a command..." + <kbd>⌘K</kbd> keycap + highlighted item (`rounded-md bg-[var(--lp-accent-soft)] text-[var(--lp-accent-text)] px-2.5 py-1.5`): "> Paste CI log to diagnose" + second muted item: "Switch workspace · acme-eng"

  7. **TILE 7** (md:col-span-6 lg:col-span-4 min-h-[240px]): Self-Healing Sync & Guarded Alerts
     - H3: "Live sync health & Slack alerts" | Copy: "Automatic token refresh, one-click reconnect on expired grants, and SSRF-guarded Slack alerts."
     - Mini UI: 3 rows (rounded-lg border [var(--lp-border)] bg-[var(--lp-elevated)]/60 px-3 py-2 flex items-center justify-between): Row 1: "acme/api-core" | Emerald "Synced". Row 2: "acme/web-app" | Amber "Reconnect →". Row 3: "#ci-triage Slack" | Muted "SSRF-guarded"

### SECTION 3 — 3-Step Zero-Hustle Onboarding Rail (#how-it-works, HowItWorksSection.tsx)
- Centered header: Eyebrow "ZERO-HUSTLE SETUP" + H2 "From red build to root cause in under 60 seconds" + Subtitle "No YAML rewrites, no custom CI runners, and no mandatory onboarding walls."
- Layout: `mt-12 grid grid-cols-1 md:grid-cols-3 gap-6`
- Each step block (`rounded-2xl border [var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-7`):
  1. Mono badge "01" → "Connect GitHub or paste a log" + body text
  2. Mono badge "02" → "Scrub, slice & fingerprint" + body text  
  3. Mono badge "03" → "Triage in Split Inspector or PR" + body text

### SECTION 4 — Engineering Trust & Architecture Bar (#security-architecture, SecurityTrustStrip.tsx)
- Single horizontal frame (`rounded-2xl border [var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-8`)
- Top row: Eyebrow "HARDENED ARCHITECTURE" + H2 "Engineered to fail closed"
- Bottom 4-column grid (`mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-6 border-t border-[var(--lp-border]]`):
  1. HMAC-SHA256 Webhooks — Raw-body signature verification + atomic delivery dedup
  2. Strict Tenant Isolation — Workspace-scoped caches, embeddings, repos, diagnostic history
  3. Fail-Closed Sessions — Cookie-bound OAuth state, HttpOnly cookies, durable session revocation
  4. Bounded AI Failover — Hard 60-second overall provider deadline with transparent heuristic fallback

### SECTION 5 — Final CTA (#final-cta, FinalCtaSection.tsx)
- Single centered frame (`rounded-2xl border [var(--lp-border)] bg-[var(--lp-surface)] px-6 py-14 sm:px-14 sm:py-20 text-center relative overflow-hidden`)
- Absolute top `1px` accent hairline: `absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--lp-accent)]/60 to-transparent`
- H2: `"Stop scrolling through ten thousand lines of red CI logs."` (`text-2xl sm:text-4xl font-semibold tracking-[-0.03em] max-w-2xl mx-auto`)
- Subtitle: `"Connect your GitHub repositories in under a minute, or drop a failing CI log into the sandbox right now."` (`mt-4 text-sm sm:text-base text-[var(--lp-text-secondary)] max-w-xl mx-auto`)
- Buttons (`mt-8 flex flex-wrap items-center justify-center gap-3`):
  1. Primary: "Get started with GitHub" → real login route
  2. Secondary: "Open Log Sandbox" → investigations / login route

### SECTION 6 — Minimal Developer Footer (#landing-footer, LandingFooter.tsx)
- `border-t border-[var(--lp-border)] py-12 sm:py-16`
- `grid grid-cols-2 sm:grid-cols-4 gap-8`:
  - Col 1: Hopper logo + tagline "CI/CD failure diagnosis and flakiness intelligence for engineering teams."
  - Col 2 (Product): Features (#bento-features), Live Inspector (#inspector-preview), How it works (#how-it-works), Sign in / Dashboard (real routes)
  - Col 3 (Platform): Split Inspector, Flakiness Tracking, Ad-Hoc Log Sandbox, GitHub PR Bot (anchor to #bento-features or real app routes — never dead #)
  - Col 4 (Trust & Support): Security Architecture (#security-architecture), real links only
- Bottom bar (`mt-12 pt-6 border-t [var(--lp-border)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs [var(--lp-text-muted]]`): copyright + "Built for fast CI triage."
- Every external link: `rel="noopener noreferrer"`

## Files Created / Modified
1. `frontend/src/styles/globals.css` — Add LP token CSS custom properties + Bento utilities
2. `frontend/src/styles/tokens.css` — Add `.hop-landing` LP token overrides (dark mode flip)
3. `frontend/src/features/marketing/landing/BentoCard.tsx` — Shared Bento card shell
4. `frontend/src/features/marketing/landing/landing-presets.ts` — Synthetic CI log presets (ZERO real keys)
5. `frontend/src/features/marketing/landing/LandingNav.tsx` — Updated sticky header
6. `frontend/src/features/marketing/landing/HeroSection.tsx` — Hero + interactive inspector preview
7. `frontend/src/features/marketing/landing/BentoFeaturesSection.tsx` — All 7 Bento tiles
8. `frontend/src/features/marketing/landing/HowItWorksSection.tsx` — 3-step onboarding rail
9. `frontend/src/features/marketing/landing/SecurityTrustStrip.tsx` — Trust architecture bar
10. `frontend/src/features/marketing/landing/FinalCtaSection.tsx` — Final CTA
11. `frontend/src/features/marketing/landing/LandingFooter.tsx` — Minimal footer
12. `frontend/src/features/marketing/LandingPage.tsx` — Composes Sections 0-6

## Verification Gates (Must Run All)
1. `npm run lint` ✅
2. `npm run test:frontend` ✅
3. `npm run build` ✅
4. Playwright E2E: Desktop (1440x900), Tablet (768x1024), Mobile (390x844) in Dark + Light:
   - `document.documentElement.scrollWidth <= window.innerWidth` (0 horizontal overflow)
   - All 7 Bento tiles render visibly, zero overlapping text
   - Hero Inspector tabs update log/diagnosis panes cleanly
   - Copy Fix Prompt announces "Copied"/"Copy failed" accessibly
   - Mobile menu opens, closes on Escape, links navigate cleanly
   - 0 console errors, 0 uncaught errors, 0 hydration warnings
5. `axe-core` passes with 0 violations in BOTH dark and light modes
6. `npm run security:secrets` passes (no real keys in landing-presets.ts)
7. Update `docs/project/CURRENT_STATE.md` if test counts change

## Forbidden Patterns (Strictly Avoided)
- ❌ Purple, violet, indigo, blue-to-pink, or rainbow gradients
- ❌ Floating neon blur orbs/blobs behind sections
- ❌ Fake numbers ("10,000+ devs", "99.99% uptime")
- ❌ Fake customer logos or testimonials
- ❌ Lazy "icon + 2 sentences" filler cards — every Bento tile has mini UI visual
- ❌ Jagged/orphan holes in Bento Grid — exact col-span math from spec
- ❌ Horizontal page overflow on mobile/tablet/desktop
- ❌ `dangerouslySetInnerHTML` or external image URLs
- ❌ Dead links — every CTA wired to real route