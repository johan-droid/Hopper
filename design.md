# Design: Hopper

The locked design system for Hopper. Every UI change reads this first and all public and authenticated surfaces share it.

## System
- Genre: modern-minimal
- Shape of the first page: Bento hero + single-action gateway (`/`, `/login`, `/auth`) and app screen workbench (`/app/*`)
- Theme: brand (Hopper emerald `#10B981` on dark graphite ground, structured with Hallmark Console hairline-panel discipline)
- Axes: dark/grotesk-sans/chromatic-emerald · posture: restrained

## Tokens
`frontend/src/styles/globals.css` (`:root` and `.light`) is the source of truth, mapped in `frontend/tailwind.config.js`:
```css
:root {
  --surface-canvas: 7 9 14;         /* oklch(13% 0.01 255) — page ground */
  --surface-base: 11 14 20;         /* oklch(16% 0.01 255) — sidebar and topbar */
  --surface-raised: 17 21 30;       /* oklch(20% 0.012 255) — primary panels */
  --surface-overlay: 25 30 41;      /* oklch(24% 0.014 255) — elevated panels, hover, floating menus */
  --surface-inset: 4 6 10;          /* oklch(11% 0.008 255) — log wells and inputs */
  --text-primary: 240 244 250;
  --text-secondary: 158 170 190;
  --text-muted: 126 140 162;        /* >= 4.5:1 on raised/base */
  --text-faint: 112 126 148;
  --accent: 16 185 129;             /* Hopper brand emerald (#10B981) */
  --accent-bright: 110 231 183;
  --accent-contrast: 5 18 14;
  --font-sans: "Inter", system-ui, -apple-system, sans-serif;
  --font-mono: "JetBrains Mono", Menlo, Monaco, Consolas, monospace;
}
```
Minimum functional text size is `11px` (`text-xs` = `12px` for labels, table heads, and metadata; `text-sm` = `14px` for body and cells). Monospace is reserved exclusively for code, log lines, commit SHAs, fingerprint hashes, and tabular figures.

## Controls
- Primary: `--accent` fill with `--accent-contrast` ink · `rounded-md` (10px) · `36px` (`h-9`) in app, `48px` (`h-12`) in marketing/auth
- Secondary: `1px` `--border-subtle` hairline on `--surface-overlay` · same radius and height
- Focus: instant `2px solid rgb(var(--accent))` `:focus-visible` outline with `2px` offset (`-3px` inset on inputs)

## Motion
- Character: brisk, state-driven (`transform` and `opacity` only; progress bars use `scaleX` rather than `width`).
- No decorative glow orbs (`blur-3xl`), no `transition: all`, no infinite decorative loops.
- `prefers-reduced-motion: reduce` collapses spatial transitions to `0.01ms` and preserves opacity state feedback.

## Investigation Grammar
- **Verified evidence** (exit code, framework, SHA-256 fingerprint, line-numbered `LogViewer`, cross-run timeline) renders in neutral inset wells (`--surface-inset`) with tabular metadata.
- **AI / deterministic inference** (root cause clues, flakiness assessment, suggested next checks) carries an explicit provenance label (`AI hypothesis` or `Deterministic rule engine`) separate from the verified log lines.

## Exports
- `frontend/src/styles/globals.css`
- `frontend/tailwind.config.js`
- `docs/design/HOPPER_DESIGN_SYSTEM.md`
