/**
 * One-off design capture: drives the real production build in Chromium and
 * writes screenshots to docs/design/screenshots/after.
 *
 * Every /api/** response is a Playwright fixture, so the images verify layout,
 * hierarchy, layering and overflow — not backend behaviour. Each capture also
 * asserts no horizontal overflow and reports console/page errors.
 */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const BASE = 'http://127.0.0.1:4173';
const OUT = new URL('../../docs/design/screenshots/after/', import.meta.url).pathname;

const WORKSPACES = [
  {
    id: 'ws-platform',
    name: 'Platform Infrastructure',
    type: 'organization',
    owner_id: 'u-1',
    is_public: false,
    created_at: '2026-01-04T09:00:00.000Z',
  },
  {
    id: 'ws-core',
    name: 'Core Services',
    type: 'team',
    owner_id: 'u-1',
    is_public: false,
    created_at: '2026-02-11T09:00:00.000Z',
  },
];

const PROFILE = {
  id: 'profile-1',
  user_id: 'u-1',
  username: 'octocat',
  full_name: 'Octo Cat',
  avatar_url: null,
  current_workspace_id: 'ws-platform',
  created_at: '2026-01-01T00:00:00.000Z',
};

const REPOSITORIES = [
  ['repo-1', 'hopper/hopper-web', 'main', true],
  ['repo-2', 'hopper/hopper-api', 'main', true],
  ['repo-3', 'acme/checkout-service', 'trunk', true],
  ['repo-4', 'acme/payments-gateway', 'main', false],
  ['repo-5', 'northwind/data-pipeline', 'develop', true],
  ['repo-6', 'northwind/mobile-app', 'main', true],
].map(([id, full_name, default_branch, is_active]) => ({
  id,
  org_id: 'org-1',
  workspace_id: 'ws-platform',
  github_repo_id: Number(id.replace('repo-', '')) * 1000,
  full_name,
  default_branch,
  is_active,
  created_at: '2026-03-02T10:00:00.000Z',
}));

const FAILURE_SEED = [
  ['repo-1', 'CI', 'test / unit', 'Run unit tests', 'a1b2c3d', 'main', 42, '2026-12-05T09:12:00.000Z'],
  ['repo-1', 'e2e', 'e2e / chromium', 'Run end-to-end tests', 'b2c3d4e', 'main', 42, '2026-12-05T07:40:00.000Z'],
  ['repo-2', 'CI', 'build / bundle', 'Build application', 'c3d4e5f', 'main', null, '2026-12-04T18:05:00.000Z'],
  ['repo-3', 'Deploy', 'checkout / integration', 'Run integration tests', 'd4e5f6a', 'trunk', 91, '2026-12-04T14:22:00.000Z'],
  ['repo-3', 'CI', 'test / unit', 'Run unit tests', 'e5f6a7b', 'trunk', 91, '2026-12-03T11:48:00.000Z'],
  ['repo-5', 'Nightly', 'pipeline / ingest', 'Ingest fixtures', 'f6a7b8c', 'develop', null, '2026-12-02T03:00:00.000Z'],
];

const failuresFor = (repoId) =>
  FAILURE_SEED.filter((row) => row[0] === repoId).map((row, index) => ({
    id: `${repoId}-failure-${index + 1}`,
    githubRunId: 4821 + index,
    githubJobId: 9911 + index,
    workflowName: row[1],
    jobName: row[2],
    failedStepName: row[3],
    commitSha: row[4].repeat(5).slice(0, 40),
    branch: row[5],
    prNumber: row[6],
    actorLogin: 'octocat',
    exitCode: 1,
    durationMs: 91_000,
    failedAt: row[7],
    sanitizedLogSnippet:
      'FAIL src/auth/jwt-verifier.spec.ts\n  ● JWT verifier › rejects an expired token\n    AssertionError: expected <redacted> to deeply equal <redacted>',
  }));

const DIAGNOSES = Array.from({ length: 9 }).map((_, index) => ({
  id: `diag-${index + 1}`,
  failureId: `repo-1-failure-${index + 1}`,
  repoFullName: REPOSITORIES[index % REPOSITORIES.length].full_name,
  workflowName: 'CI',
  jobName: 'test / unit',
  failedStepName: 'Run unit tests',
  commitSha: 'a1b2c3d4e5f6a7b8c9d0',
  branch: 'main',
  prNumber: 42,
  signatureHash: `f3a9c21b8d47e6a0b1c2d3e4f5${String(index).padStart(2, '0')}`,
  errorCategory: ['assertion', 'timeout', 'oom', 'network'][index % 4],
  flakinessScore: [87, 64, 41, 12][index % 4],
  rootCauseClues:
    'The token verifier asserts on a clock boundary; the fixture clock is frozen at the epoch.',
  likelyFlakyTest: null,
  suggestedNextCheck: 'Await the total being visible before asserting the amount.',
  localReproCommand: 'npm test -- src/auth/jwt-verifier.spec.ts',
  llmModelUsed: 'groq/llama-3.3-70b',
  createdAt: `2026-12-0${(index % 5) + 1}T0${index % 9}:00:00.000Z`,
}));

const SIGNATURE = {
  id: 'sig-1',
  signatureHash: 'f3a9c21b8d47e6a0b1c2d3e4f5a6b7c8',
  normalizedTemplate: 'assertionerror expected <*> to deeply equal <*> at <*>',
  testIdentifier: 'JWT verifier › rejects an expired token',
  errorCategory: 'assertion',
  flakinessScore: 87,
  totalOccurrences: 34,
  mainBranchOccurrences: 21,
  uniquePrsAffected: 6,
  sameShaRetryPasses: 9,
  cachedRootCause:
    'The verifier compares against a token whose exp claim is evaluated in the past; the assertion fails before any clock skew tolerance runs.',
  cachedNextCheck: 'Assert on the verifier error, not on the decoded payload.',
  firstSeenAt: '2026-10-02T08:00:00.000Z',
  lastSeenAt: '2026-12-05T09:12:00.000Z',
  crossRunTimeline: Array.from({ length: 4 }).map((_, index) => ({
    githubRunId: 4821 + index,
    workflowName: 'CI',
    jobName: 'test / unit',
    failedStepName: 'Run unit tests',
    commitSha: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
    branch: index % 2 === 0 ? 'main' : 'feat/clock-inject',
    prNumber: index % 2 === 0 ? 42 : 38,
    failedAt: `2026-12-0${index + 1}T09:12:00.000Z`,
    sanitizedLogSnippet: 'AssertionError: expected <redacted> to deeply equal <redacted>',
  })),
};

const MEMBERS = [
  ['u-1', 'octocat', 'Octo Cat', 'owner'],
  ['u-2', 'triage', 'Triage Bot', 'maintainer'],
  ['u-3', 'hubot', 'Hubot', 'member'],
].map(([user_id, username, full_name, role]) => ({
  id: `member-${user_id}`,
  workspace_id: 'ws-platform',
  user_id,
  role,
  status: 'active',
  username,
  full_name,
}));

const HEALTH = {
  status: 'healthy',
  service: 'hopper', version: '1.0.0', environment: 'production',
  timestamp: '2026-12-05T09:15:00.000Z', uptimeSeconds: 128_400,
  dependencies: {
    database: { isHealthy: true, latencyMs: 4, pgVersion: '16.4', hasPgvector: true },
    coordination: { isHealthy: true, latencyMs: 2 },
    queue: { isHealthy: true, latencyMs: 3, pending: 0, failed: 0 },
  },
};

const json = (route, body) => route.fulfill({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

const handleApi = async (route, request) => {
  const url = new URL(request.url());
  const path = url.pathname;

  if (path === '/api/auth/me') {
    return json(route, {
      success: true,
      authenticated: true,
      user: { id: 'u-1', login: 'octocat', email: 'engineer@example.com', name: 'Octo Cat' },
      profile: PROFILE,
      currentWorkspaceId: 'ws-platform',
      currentWorkspace: WORKSPACES[0],
      workspaces: WORKSPACES,
    });
  }
  if (path === '/api/workspaces') {
    return json(route, { success: true, count: WORKSPACES.length, workspaces: WORKSPACES });
  }
  if (path === '/api/user/profile') return json(route, { success: true, profile: PROFILE });
  if (path === '/api/health') return json(route, HEALTH);
  if (path === '/api/repositories') {
    return json(route, { success: true, count: REPOSITORIES.length, repositories: REPOSITORIES });
  }
  const failures = path.match(/^\/api\/repositories\/([^/]+)\/failures$/);
  if (failures) {
    const rows = failuresFor(decodeURIComponent(failures[1]));
    return json(route, { repoId: decodeURIComponent(failures[1]), failureCount: rows.length, failures: rows });
  }
  if (path === '/api/diagnose/history') {
    return json(route, { success: true, count: DIAGNOSES.length, diagnoses: DIAGNOSES });
  }
  const signature = path.match(/^\/api\/signatures\/([^/]+)$/);
  if (signature) return json(route, SIGNATURE);
  const members = path.match(/^\/api\/workspaces\/([^/]+)\/members$/);
  if (members) return json(route, { success: true, count: MEMBERS.length, members: MEMBERS });
  if (path === '/api/onboarding') return json(route, { success: true, records: [] });
  if (path === '/api/onboarding/reset') return json(route, { success: true, clearedCount: 0 });
  if (path === '/api/onboarding') return json(route, { success: true, record: {} });
  if (path === '/api/billing/checkout') {
    return json(route, { success: true, mock: true, message: 'Checkout is not configured in this capture.' });
  }
  if (path === '/api/auth/sync') {
    return json(route, {
      success: true, syncedAt: '2026-12-05T09:15:00.000Z', user: { id: 'u-1' },
      workspaceId: 'ws-platform',
      stats: { organizationsSynced: 2, repositoriesSynced: 6 },
      organizations: [], repositories: [],
    });
  }
  return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"capture_stub"}' });
};

const SESSION = {
  access_token: 'capture-fixture-token',
  refresh_token: 'capture-fixture-refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    aud: 'authenticated', role: 'authenticated',
    email: 'engineer@example.com',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    phone: '', confirmed_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-01-01T00:00:00.000Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {}, identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
};

const SHOTS = [
  ['/', 'landing', [[1440, 900], [390, 844]]],
  ['/login', 'login', [[1440, 900], [390, 844]]],
  ['/app/overview', 'overview', [[1920, 1080], [1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844]]],
  ['/app/repositories', 'repositories', [[1920, 1080], [1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844]]],
  ['/app/repositories/repo-1', 'repository-detail', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/activity', 'activity', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/investigations', 'investigations', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/investigations/f3a9c21b8d47e6a0b1c2d3e4f5a6b7c8', 'signature', [[1440, 900], [390, 844]]],
  ['/app/diagnoses', 'diagnoses', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/trends', 'trends', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/integrations', 'integrations', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/settings/general', 'settings-general', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/settings/members', 'settings-members', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/settings/security', 'settings-security', [[1440, 900], [1024, 768], [390, 844]]],
  ['/app/settings/billing', 'settings-billing', [[1440, 900], [1024, 768], [390, 844]]],
  ['/missing-route', 'not-found', [[1440, 900], [390, 844]]],
];

await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const report = [];
let failures = 0;

for (const [path, prefix, viewports] of SHOTS) {
  for (const [width, height] of viewports) {
    const context = await browser.newContext({
      viewport: { width, height },
      colorScheme: 'dark',
      locale: 'en-US',
      timezoneId: 'UTC',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.addInitScript(
      ({ session }) => {
        window.localStorage.setItem('hopper.auth', JSON.stringify(session));
      },
      { session: SESSION },
    );
    await page.route('**/api/**', handleApi);

    await page.goto(BASE + path, { waitUntil: 'networkidle' });

    // The marketing page arms IntersectionObserver-driven reveals on hydration.
    // A fullPage capture never scrolls, so every still-hidden section is
    // scrolled through first — exactly what e2e/visual.spec.ts does.
    if (path === '/') {
      await page.waitForFunction(() => Boolean(document.querySelector('[data-visible="false"]')));
      await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            let attempts = 0;
            const revealNext = () => {
              const hidden = Array.from(document.querySelectorAll('[data-visible="false"]'));
              if (hidden.length === 0) return resolve();
              if (++attempts > 80) return reject(new Error(`${hidden.length} sections never revealed`));
              hidden[0].scrollIntoView({ block: 'center' });
              window.setTimeout(revealNext, 100);
            };
            revealNext();
          }),
      );
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll('[data-visible]')).every(
          (el) => el.getAttribute('data-visible') === 'true',
        ),
      );
      await page.locator('[data-demo-stage]').scrollIntoViewIfNeeded();
      await page
        .locator('[data-demo-state="complete"]')
        .waitFor({ timeout: 15_000 })
        .catch(() => console.log('  note: demo did not reach complete before capture'));
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);
    }

    // Dismiss first-run onboarding overlays so the route itself is visible.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const dialog = page.locator('[role="dialog"]').first();
      if (await dialog.count()) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
      }
    }
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForTimeout(400);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    const overflows = overflow.scrollWidth > overflow.innerWidth + 1;

    const name = `${prefix}-${width}.png`;
    await page.screenshot({ path: OUT + name, fullPage: true });
    if (overflows) failures += 1;
    report.push({ name, overflows, errors: errors.length, firstError: errors[0] });
    await context.close();
  }
}

// ---------------------------------------------------------------------------
// Layer 4 verification: floating surfaces that only exist after interaction.
// ---------------------------------------------------------------------------
const interactive = async (label, width, height, act) => {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: 'dark',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));
  await page.addInitScript(({ session }) => {
    window.localStorage.setItem('hopper.auth', JSON.stringify(session));
  }, { session: SESSION });
  await page.route('**/api/**', handleApi);
  await page.goto(BASE + '/app/overview', { waitUntil: 'networkidle' });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await page.locator('[role="dialog"]').count()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }
  }
  await act(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(350);

  const name = `${label}-${width}.png`;
  await page.screenshot({ path: OUT + name, fullPage: false });
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  report.push({ name, overflows, errors: errors.length, firstError: errors[0] });
  await context.close();
};

await interactive('interaction-command-palette', 1440, 900, async (page) => {
  await page.getByRole('button', { name: /open command palette/i }).click();
  await page.waitForTimeout(300);
});

await interactive('interaction-user-menu', 1440, 900, async (page) => {
  await page.getByRole('button', { name: /@octocat/i }).click();
  await page.waitForTimeout(250);
});

await interactive('interaction-mobile-nav', 390, 844, async (page) => {
  await page.getByRole('button', { name: /open navigation/i }).click();
  await page.waitForTimeout(400);
});

await browser.close();

const overflowRows = report.filter((row) => row.overflows);
const errorRows = report.filter((row) => row.errors > 0);
console.log(`captured ${report.length} screenshots`);
console.log(`overflow failures: ${overflowRows.length}`);
for (const row of overflowRows) console.log('  OVERFLOW', row.name);
console.log(`captures with console errors: ${errorRows.length}`);
for (const row of errorRows) console.log('  ERR', row.name, '->', row.firstError?.slice(0, 160));
if (failures > 0 || errorRows.length > 0) process.exitCode = 1;
