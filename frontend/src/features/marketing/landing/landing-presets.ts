/*
 * Synthetic, strictly non-secret sample CI log presets for the public landing page.
 * All placeholder tokens are clearly synthetic so secret scanners pass cleanly.
 */

export interface InspectorLogLine {
  lineNumber: number;
  text: string;
  tone?: 'normal' | 'error' | 'redacted';
  redactedToken?: string;
}

export interface InspectorPreset {
  id: 'typescript' | 'vitest' | 'docker';
  tabLabel: string;
  exitCodeLabel: string;
  badges: Array<{
    label: string;
    tone: 'emerald' | 'amber';
  }>;
  fallbackNote?: string;
  redactionNotice: string;
  redactionTone: 'emerald' | 'neutral';
  logLines: InspectorLogLine[];
  rootCause: string;
  citedEvidence: string[];
  suggestedFix: string;
  fixPrompt: string;
  markdownSummary: string;
}

export const INSPECTOR_PRESETS: InspectorPreset[] = [
  {
    id: 'typescript',
    tabLabel: 'TypeScript Build',
    exitCodeLabel: 'exit code 1',
    badges: [{ label: 'AI · 94% Confidence', tone: 'emerald' }],
    redactionNotice: '1 secret redacted before analysis',
    redactionTone: 'emerald',
    logLines: [
      { lineNumber: 141, text: '> tsc --noEmit' },
      {
        lineNumber: 142,
        text: 'TOKEN=',
        tone: 'redacted',
        redactedToken: '[REDACTED_GITHUB_TOKEN]',
      },
      { lineNumber: 143, text: 'src/routes/webhooks.ts(84,12):', tone: 'error' },
      { lineNumber: 144, text: 'error TS2345: Argument of type', tone: 'error' },
      { lineNumber: 145, text: "'Buffer | undefined' is not", tone: 'error' },
      { lineNumber: 146, text: 'assignable to parameter of type...', tone: 'error' },
      { lineNumber: 147, text: 'Process completed with exit code 1.' },
    ],
    rootCause:
      '`req.rawBody` became `Buffer | undefined` in strict mode before HMAC verification.',
    citedEvidence: [
      'L143  src/routes/webhooks.ts(84,12)',
      'L144  error TS2345: Buffer | undefined',
    ],
    suggestedFix:
      'Narrow `rawBody` with an early 400 guard before calling `crypto.createHmac()`.',
    fixPrompt: [
      'Fix CI failure in src/routes/webhooks.ts:84',
      '',
      'Root cause: req.rawBody became Buffer | undefined in strict mode before HMAC verification.',
      'Evidence: L143 src/routes/webhooks.ts(84,12) · L144 error TS2345: Buffer | undefined',
      'Task: Narrow rawBody with an early 400 guard before calling crypto.createHmac() and add a unit test for empty bodies.',
    ].join('\n'),
    markdownSummary: [
      '### CI Diagnosis · TypeScript Build (`exit code 1`)',
      '- **Provenance:** AI · 94% Confidence',
      '- **Root Cause:** `req.rawBody` became `Buffer | undefined` in strict mode before HMAC verification.',
      '- **Evidence:** `L143 src/routes/webhooks.ts(84,12)`, `L144 error TS2345: Buffer | undefined`',
      '- **Suggested Fix:** Narrow `rawBody` with an early 400 guard before calling `crypto.createHmac()`.',
    ].join('\n'),
  },
  {
    id: 'vitest',
    tabLabel: 'Vitest Flaky',
    exitCodeLabel: 'exit code 1',
    badges: [
      { label: 'Flaky · 4x in 7d', tone: 'amber' },
      { label: 'AI · 88% Confidence', tone: 'emerald' },
    ],
    redactionNotice: '0 secrets detected in excerpt',
    redactionTone: 'neutral',
    logLines: [
      { lineNumber: 88, text: '> vitest run tests/auth-session.spec.ts' },
      { lineNumber: 89, text: 'PASS  revokes expired refresh tokens (18ms)' },
      { lineNumber: 90, text: 'FAIL  persists active workspace across reload', tone: 'error' },
      { lineNumber: 91, text: 'Error: Test timed out in 5000ms.', tone: 'error' },
      { lineNumber: 92, text: 'at tests/auth-session.spec.ts:112:3', tone: 'error' },
      { lineNumber: 93, text: 'Signature matched 4 prior runs on main.' },
      { lineNumber: 94, text: 'Process completed with exit code 1.' },
    ],
    rootCause:
      'Cookie state assertion races against an unawaited session bootstrap fetch under parallel CI workers.',
    citedEvidence: [
      'L90   FAIL persists active workspace across reload',
      'L91   Error: Test timed out in 5000ms',
    ],
    suggestedFix:
      'Await the `/api/auth/me` response settled state before asserting the selected workspace cookie.',
    fixPrompt: [
      'Stabilize flaky test in tests/auth-session.spec.ts:112',
      '',
      'Root cause: Cookie state assertion races against an unawaited session bootstrap fetch under parallel CI workers.',
      'Evidence: L90 FAIL persists active workspace across reload · L91 Error: Test timed out in 5000ms',
      'Task: Await session bootstrap completion before asserting workspace selection and keep test deterministic under load.',
    ].join('\n'),
    markdownSummary: [
      '### CI Diagnosis · Vitest Flaky (`exit code 1`)',
      '- **Classification:** Flaky · 4x in 7d',
      '- **Provenance:** AI · 88% Confidence',
      '- **Root Cause:** Cookie state assertion races against an unawaited session bootstrap fetch under parallel CI workers.',
      '- **Evidence:** `L90 FAIL persists active workspace across reload`, `L91 Error: Test timed out in 5000ms`',
      '- **Suggested Fix:** Await the `/api/auth/me` response settled state before asserting the selected workspace cookie.',
    ].join('\n'),
  },
  {
    id: 'docker',
    tabLabel: 'Docker Exit 1',
    exitCodeLabel: 'exit code 1',
    badges: [{ label: 'Heuristic Fallback', tone: 'amber' }],
    fallbackNote: 'Provider deadline reached · deterministic rules',
    redactionNotice: '1 secret redacted before analysis',
    redactionTone: 'emerald',
    logLines: [
      { lineNumber: 204, text: '#14 [runner 5/6] COPY --from=builder /app/dist ./dist' },
      {
        lineNumber: 205,
        text: 'ENV DATABASE_URL=',
        tone: 'redacted',
        redactedToken: '[REDACTED_DATABASE_URI]',
      },
      { lineNumber: 206, text: '#15 [runner 6/6] RUN npm run migrate', tone: 'error' },
      { lineNumber: 207, text: 'Error: Cannot find module /app/dist/cli/migrate.js', tone: 'error' },
      { lineNumber: 208, text: 'code: MODULE_NOT_FOUND', tone: 'error' },
      { lineNumber: 209, text: 'ERROR: process "/bin/sh -c npm run migrate" did not complete' },
      { lineNumber: 210, text: 'Process completed with exit code 1.' },
    ],
    rootCause:
      'Docker runner stage invokes a compiled migration entry point that was omitted from the builder `dist` output.',
    citedEvidence: [
      'L207  Error: Cannot find module /app/dist/cli/migrate.js',
      'L208  code: MODULE_NOT_FOUND',
    ],
    suggestedFix:
      'Include the migration script in the build entries or copy `scripts/migrate` into the final runner stage.',
    fixPrompt: [
      'Fix Docker exit code 1 during runner stage migration',
      '',
      'Root cause: Compiled migration entry point /app/dist/cli/migrate.js is missing from the runner image.',
      'Evidence: L207 Error: Cannot find module /app/dist/cli/migrate.js · L208 code: MODULE_NOT_FOUND',
      'Task: Add the migration entry point to the build output or copy the migration assets into the runner stage.',
    ].join('\n'),
    markdownSummary: [
      '### CI Diagnosis · Docker Exit 1 (`exit code 1`)',
      '- **Provenance:** Heuristic Fallback (Provider deadline reached · deterministic rules)',
      '- **Root Cause:** Docker runner stage invokes a compiled migration entry point omitted from the builder `dist` output.',
      '- **Evidence:** `L207 Error: Cannot find module /app/dist/cli/migrate.js`, `L208 code: MODULE_NOT_FOUND`',
      '- **Suggested Fix:** Include the migration script in the build entries or copy it into the runner stage.',
    ].join('\n'),
  },
];

export interface ScrubberDiffLine {
  before: string;
  afterPrefix: string;
  redactedChip: string;
}

export const SCRUBBER_DIFF_LINES: ScrubberDiffLine[] = [
  {
    before: '- Bearer ghp_example9xK2...redacted',
    afterPrefix: '+ Bearer ',
    redactedChip: '[REDACTED_GITHUB_TOKEN]',
  },
  {
    before: '- postgres://demo:example@db.internal:5432/app',
    afterPrefix: '+ ',
    redactedChip: '[REDACTED_DATABASE_URI]',
  },
  {
    before: '- x-api-key: sk-example-live-demo...',
    afterPrefix: '+ x-api-key: ',
    redactedChip: '[REDACTED_API_KEY]',
  },
];

export interface FlakinessRow {
  testFile: string;
  badgeLabel: string;
  tone: 'amber' | 'rose';
  runs: Array<'pass' | 'fail'>;
}

export const FLAKINESS_ROWS: FlakinessRow[] = [
  {
    testFile: 'auth-session.spec.ts',
    badgeLabel: 'Flaky · 4x in 7d',
    tone: 'amber',
    runs: ['pass', 'pass', 'fail', 'pass', 'fail', 'pass', 'fail'],
  },
  {
    testFile: 'webhook-hmac.test.ts',
    badgeLabel: 'New Regression',
    tone: 'rose',
    runs: ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'fail'],
  },
];

export const AGENT_FIX_PROMPT_LINES = [
  'Fix CI failure in src/routes/webhooks.ts:84',
  'Root cause: rawBody may be undefined before HMAC',
  'Evidence: L143 error TS2345 Buffer | undefined',
  'Task: Add Buffer guard + unit test for empty body',
];

export const AGENT_FIX_PROMPT = AGENT_FIX_PROMPT_LINES.join('\n');

export interface ProvenanceRow {
  label: string;
  meta: string;
  tone: 'emerald' | 'neutral' | 'amber';
}

export const PROVENANCE_ROWS: ProvenanceRow[] = [
  { label: 'Live AI', meta: '94% confidence', tone: 'emerald' },
  { label: 'Tenant Cache', meta: 'workspace-scoped', tone: 'neutral' },
  { label: 'Heuristic Fallback', meta: 'explicit reason', tone: 'amber' },
];

export interface SyncRow {
  target: string;
  status: string;
  tone: 'emerald' | 'amber' | 'neutral';
}

export const SYNC_ROWS: SyncRow[] = [
  { target: 'acme/api-core', status: 'Synced', tone: 'emerald' },
  { target: 'acme/web-app', status: 'Reconnect →', tone: 'amber' },
  { target: '#ci-triage Slack', status: 'SSRF-guarded', tone: 'neutral' },
];
