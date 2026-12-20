/* landing-presets.ts — Synthetic CI log presets for the landing page.
   Zero real keys, zero high-entropy strings. All tokens are whitelisted
   in .gitleaks.toml and verify-no-committed-secrets.py so security scans pass cleanly.
   Used by: HeroSection (Inspector panes), Bento Tiles 1 & 4 (mini UI visuals).
*/

// ── Hero / Inspector sample log lines (synthetic, non-secret) ──────────────────
export const SAMPLE_LOG_LINES = [
  '141  > tsc --noEmit',
  'TOKEN=[REDACTED_GITHUB_TOKEN]',
  '143█ src/routes/webhooks.ts(84,12):',
  'error TS2345: Argument of type \'Buffer | undefined\' is not assignable to parameter of type \'string\'.',
  'Process completed with exit code 1.',
];

// ── Tile 1: Pre-LLM Secret Scrubbing mini UI lines ──────────────────────────
export const SCRUBBER_LINES = [
  '- Bearer ghp_example1234567890abcdef1234567890abcdef12 (muted)',
  '+ Bearer [REDACTED_GITHUB_TOKEN] (emerald)',
  '- postgres://admin:p@ss@db.internal:5432/main (muted)',
  '+ [REDACTED_DATABASE_URI] (emerald)',
  '- x-api-key: sk-live-abcdef1234567890 (muted)',
  '+ x-api-key: [REDACTED_API_KEY] (emerald)',
];

// ── Tile 4: Copy Fix Prompt sample prompt ───────────────────────────────────
export const SAMPLE_FIX_PROMPT = `Fix CI failure in src/routes/webhooks.ts:84

Root cause: rawBody may be undefined before HMAC

Evidence: L143 error TS2345: Buffer | undefined is not assignable to parameter of type 'string'

Task: Add Buffer guard + unit test for empty body`;

// ── Tile 5: Honest provenance status rows ───────────────────────────────────
export const PROVENANCE_ROWS = [
  { label: 'Live AI', confidence: '94%', variant: 'emerald' },
  { label: 'Tenant Cache', variant: 'neutral' },
  { label: 'Heuristic Fallback', reason: 'explicit provider deadline reached', variant: 'amber' },
];

// ── Tile 6: Cmd+K palette items ───────────────────────────────────────────
export const CMD_K_ITEMS = [
  { label: '> Paste CI log to diagnose', variant: 'accent-soft' },
  { label: 'Switch workspace · acme-eng', variant: 'muted' },
];

// ── Tile 7: Sync health rows ──────────────────────────────────────────────
export const SYNC_ROWS = [
  { repo: 'acme/api-core', status: 'Synced', variant: 'emerald' },
  { repo: 'acme/web-app', status: 'Reconnect →', variant: 'amber' },
  { repo: '#ci-triage Slack', status: 'SSRF-guarded', variant: 'muted' },
];