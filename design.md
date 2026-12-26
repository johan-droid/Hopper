# Design: Hopper

The locked design system for Hopper. Every UI change reads this first and all public and authenticated surfaces share it.

## System
- Genre: modern-minimal
- Shape of the first page: Bento hero + single-action gateway (`/`, `/login`, `/auth`) and app screen workbench (`/app/*`)
- Theme: brand — Obsidian/Zinc dark surfaces, white/Zinc light surfaces, Emerald accent
- Axes: dark/grotesk-sans/chromatic-emerald · posture: restrained

## Tokens
`frontend/src/styles/tokens.css` is the single source of truth for semantic tokens (imported after `globals.css` and before `motion.css`). `frontend/src/styles/globals.css` owns structural utilities only. Values are mapped in `frontend/tailwind.config.js`.

Dark (default) values:
```css
:root {
  --surface-canvas: 9 9 11;        /* #09090B — page ground */
  --surface-base: 14 14 17;        /* #0E0E11 — sidebar and topbar */
  --surface-raised: 17 17 20;      /* #111114 — primary panels */
  --surface-overlay: 24 24 29;     /* #18181D — elevated panels, hover, menus */
  --surface-inset: 12 13 17;       /* #0C0D11 — log wells and inputs (always dark) */
  --text-primary: 244 244 246;
  --text-secondary: 161 161 170;
  --text-muted: 139 139 153;
  --text-faint: 132 132 146;
  --border-subtle: 255 255 255;
  --border-subtle-alpha: 0.10;
  --accent: 16 185 129;            /* Emerald 500 (#10B981) */
  --accent-bright: 52 211 153;
  --accent-contrast: 4 47 46;
  --success: 16 185 129;
  --warning: 245 158 11;
  --danger: 251 113 133;
  --info: 96 165 250;
}
```
Light theme (`:root.light` / `[data-theme='light']`) defines the same token names with editorial white/Zinc surfaces and Emerald 700 (`4 120 87`) as the accent. Radii: `sm` 6px · `md` 8px · `lg` 12px · `xl` 16px. Fonts are self-hosted `Inter` (`--font-sans`) and `JetBrains Mono` (`--font-mono`).
Minimum functional text size is `11px` (`text-xs` = `12px` for labels and metadata; `text-sm` = `14px` for body and cells). Monospace is reserved for code, log lines, commit SHAs, fingerprints, and tabular figures.

## Controls
- Primary: `--accent` fill with `--accent-contrast` ink · `rounded-md` (8px) · `h-9` (36px) in app, `h-12` (48px) in marketing/auth
- Secondary: `1px` hairline border on `--surface-raised`/`--surface-overlay` · same radius and height
- Focus: `2px solid rgb(var(--accent))` `:focus-visible` outline with `2px` offset

## Motion
- Hybrid architecture: Motion 15.x (`motion/react`) for component and layout transitions; CSS transitions/keyframes (`frontend/src/styles/motion.css`) for hover and tactile micro-interactions. No other animation library.
- `MotionConfig` in `frontend/app/providers.tsx` centralizes `reducedMotion="user"` and the default spring.
- Shared spring presets (`MOTION_SPRING` in `frontend/src/components/ui/motion.tsx`) and CSS timing tokens (`--motion-*`) are the only timing sources.
- `prefers-reduced-motion: reduce` removes spatial transforms and continuous decoration; opacity state feedback remains.
- See `docs/design/HOPPER_MOTION_SYSTEM.md` for the full contract.

## Investigation Grammar
- **Verified evidence** (exit code, framework, SHA-256 fingerprint, line-numbered `LogViewer`) renders in neutral inset wells with tabular metadata. `LogViewer` ERR/WARN tags are labelled as inferred from log text, not stored backend severity.
- **AI / deterministic inference** (root cause clues, flakiness assessment, suggested next checks) carries an explicit provenance label (`AI hypothesis` or `Deterministic rule engine`) separate from the verified log lines.
- **Execution summary:** Hopper does not persist per-stage execution events. `ExecutionTimeline` is titled "Pipeline execution summary", labels each stage `Known` or `Inferred`, and never invents stage timestamps or durations.
- **Data completeness:** dashboard aggregates expose explicit states (`loading`, `empty`, `complete`, `sampled`, `partial`, `unavailable`). Sampled or partial data is labelled and never rendered as zero failures or a workspace-wide health verdict.

## Exports
- `frontend/src/styles/tokens.css` (semantic tokens)
- `frontend/src/styles/globals.css` (structure and utilities)
- `frontend/src/styles/motion.css` (CSS micro-interaction layer)
- `frontend/tailwind.config.js` (token mapping)
- `docs/design/HOPPER_DESIGN_SYSTEM.md` (full contract)
- `docs/design/HOPPER_MOTION_SYSTEM.md` (motion contract)
