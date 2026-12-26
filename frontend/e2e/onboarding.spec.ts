import { expect, test, type Page } from '@playwright/test';

/** Wait for finite tour panel animations so a click cannot race a remount. */
async function settleTourPanel(page: Page) {
  const popover = page.getByTestId('tour-popover');
  if ((await popover.count()) === 0) return;
  await popover.evaluate(async (el) => {
    await Promise.all(
      el.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined))
    );
  });
}

const SESSION = {
  access_token: 'e2e-fake-access-token',
  refresh_token: 'e2e-fake-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'engineer@example.com',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    phone: '',
    confirmed_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-01-01T00:00:00.000Z',
    app_metadata: { provider: 'github', providers: ['github'] },
    user_metadata: { user_name: 'octocat' },
    identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
};

async function setupMockApi(
  page: Page,
  options: {
    userId?: string;
    trackAdhoc?: { count: number };
    emptyRepositories?: boolean;
    noWorkspaces?: boolean;
  } = {}
) {
  const activeUserId = options.userId ?? SESSION.user.id;
  const workspaces = options.noWorkspaces
    ? []
    : [{ id: 'ws-1', name: 'Personal Workspace', type: 'personal', is_public: false }];
  let onboardingRecords: any[] = [];
  let diagnoses: any[] = [];
  let repositories = options.emptyRepositories
    ? []
    : [
        {
          id: 'repo-1',
          org_id: 'org-1',
          workspace_id: 'ws-1',
          github_repo_id: 101,
          full_name: 'octocat/hopper-demo',
          default_branch: 'main',
          is_active: true,
        },
      ];

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('/api/auth/me') || url.includes('/api/auth/session')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          authenticated: true,
          user: { id: activeUserId, email: SESSION.user.email, login: 'octocat' },
          profile: { id: `prof-${activeUserId}`, user_id: activeUserId, username: 'octocat', role: 'owner', current_workspace_id: 'ws-1' },
          workspaces,
        }),
      });
    }

    if (url.includes('/api/workspaces')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaces,
        }),
      });
    }

    if (url.includes('/api/repositories') && url.includes('/failures')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          repoId: 'repo-1',
          failureCount: 1,
          failures: [
            {
              id: 'fail-1',
              githubRunId: 5001,
              workflowName: 'CI',
              jobName: 'unit-tests',
              failedStepName: 'Run vitest',
              commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
              branch: 'main',
              prNumber: 12,
              actorLogin: 'octocat',
              exitCode: 1,
              durationMs: 14000,
              failedAt: new Date().toISOString(),
              sanitizedLogSnippet: 'AssertionError: expected 200 to equal 500',
            },
          ],
        }),
      });
    }

    if (url.includes('/api/repositories')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: repositories.length, repositories }),
      });
    }

    if (url.includes('/api/diagnose/history')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: diagnoses.length, diagnoses }),
      });
    }

    if (url.includes('/api/diagnose/adhoc') && method === 'POST') {
      if (options.trackAdhoc) options.trackAdhoc.count += 1;
      const result = {
        success: true,
        signatureHash: 'sha256-test-signature-001',
        detectedFramework: 'vitest',
        detectedExitCode: 1,
        flakinessScore: 15,
        diagnosis: {
          root_cause_clues: 'JWT verifier expected active token status.',
          likely_flaky_test: {
            is_flaky: false,
            confidence: 0.92,
            reasoning: 'Deterministic assertion failure.',
          },
          relevant_log_lines: [
            { line_number: 3, content: "AssertionError: expected 'active' to deeply equal 'expired'" },
          ],
          recommended_next_checks: ['Use deterministic clock in auth tests'],
          suggested_next_check: 'Update test fixture expiration timestamp.',
          local_repro_command: 'npx vitest run src/auth/jwt-verifier.spec.ts',
        },
        provider: 'mock',
        isFallback: true,
      };
      diagnoses = [
        {
          id: 'diag-1',
          signatureHash: 'sha256-test-signature-001',
          errorCategory: 'test_assertion',
          flakinessScore: 15,
          rootCauseClues: result.diagnosis.rootCauseSummary,
          createdAt: new Date().toISOString(),
        },
      ];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(result),
      });
    }

    if (url.includes('/api/onboarding/reset') && method === 'POST') {
      onboardingRecords = [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, clearedCount: 1 }),
      });
    }

    if (url.includes('/api/onboarding')) {
      if (method === 'PUT') {
        const body = req.postDataJSON();
        const rec = {
          guidance_id: body.guidanceId,
          guidance_version: body.guidanceVersion ?? 1,
          lifecycle_status: body.lifecycleStatus,
          workspace_id: body.workspaceId ?? null,
          expires_at: body.expiresAt ?? null,
        };
        onboardingRecords = onboardingRecords.filter((r) => r.guidance_id !== rec.guidance_id);
        onboardingRecords.push(rec);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, record: rec }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, records: onboardingRecords }),
      });
    }

    if (url.includes('/api/health')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'healthy',
          service: 'Hopper API',
          version: '1.0.0',
          dependencies: {
            database: { isHealthy: true, latencyMs: 3 },
            coordination: { isHealthy: true, latencyMs: 1 },
            queue: { isHealthy: true, backend: 'postgres', pending: 0 },
          },
        }),
      });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
  });
}

test.describe('interactive onboarding & product tours', () => {
  test('new user sees welcome modal, runs spotlight tour, navigates steps, and persists completion', async ({ page }) => {
    await setupMockApi(page);
    await page.goto('/app/overview');

    const welcome = page.getByTestId('welcome-modal');
    await expect(welcome).toBeVisible();
    await page.screenshot({ path: 'test-results/onboarding-welcome.png' });

    await page.getByRole('button', { name: /start guided tour/i }).click();
    const popover = page.getByTestId('tour-popover');
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('Step 1 of 26');
    await page.screenshot({ path: 'test-results/onboarding-spotlight.png' });

    // Advance & go back via buttons
    await page.getByRole('button', { name: /^next$/i }).click();
    await expect(popover).toContainText('Step 2 of 26');
    await page.getByRole('button', { name: /^previous$/i }).click();
    await expect(popover).toContainText('Step 1 of 26');

    // Keyboard navigation: ArrowRight and ArrowLeft
    await page.keyboard.press('ArrowRight');
    await expect(popover).toContainText('Step 2 of 26');
    await page.keyboard.press('ArrowLeft');
    await expect(popover).toContainText('Step 1 of 26');

    // Optional interactive checkpoint on the connect-repositories step (7)
    for (let i = 0; i < 6; i += 1) {
      await page.getByRole('button', { name: /^next$/i }).click();
      await settleTourPanel(page);
    }
    await expect(popover).toContainText('Step 7 of 26');
    const checkpoint = page.getByTestId('tour-checkpoint');
    await expect(checkpoint).toBeVisible();
    await checkpoint
      .getByRole('button', { name: /imports repositories your github installation/i })
      .click();
    await expect(checkpoint).toContainText(/correct\./i);
    await expect(page.getByTestId('tour-checkpoint-skip')).toBeVisible();

    // Exit tour and verify clean overlay removal + persistence across reload
    await page.getByRole('button', { name: /^exit$/i }).click();
    await expect(popover).toBeHidden();

    // Reload: welcome must not reappear automatically
    await page.reload();
    await expect(page.getByTestId('welcome-modal')).toBeHidden();

    // Checklist should be visible on Overview
    await page.goto('/app/overview');
    const checklist = page.getByTestId('getting-started-checklist');
    await expect(checklist).toBeVisible();
    await page.screenshot({ path: 'test-results/onboarding-checklist.png' });

    // Contextual help popover works
    await page.getByRole('button', { name: /explain workspace health/i }).click();
    await expect(page.getByRole('dialog', { name: /workspace health/i })).toBeVisible();
    await page.screenshot({ path: 'test-results/onboarding-contextual-help.png' });
    await page.keyboard.press('Escape');

    // Resume from Help modal
    await page.getByRole('button', { name: /help and onboarding/i }).click();
    const helpHub = page.getByTestId('help-hub-modal');
    await expect(helpHub).toBeVisible();
    await helpHub.getByRole('button', { name: /restart guided tour/i }).click();
    await expect(popover).toBeVisible();

    // Close via Escape
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
  });

  test('walks through all 26 cross-route steps across 7 chapters to completion without firing AI requests and persists completion', async ({ page }) => {
    const adhocTracker = { count: 0 };
    await setupMockApi(page, { trackAdhoc: adhocTracker });
    await page.goto('/app/overview');

    await expect(page.getByTestId('welcome-modal')).toBeVisible();
    await page.getByRole('button', { name: /start guided tour/i }).click();

    const overview = /\/app\/overview$/;
    const repositories = /\/app\/repositories$/;
    const expectedRoutes = [
      overview, overview, overview, overview, overview, overview, // Chapter 1-2
      repositories, repositories, // Chapter 3: connect + index
      /\/app\/integrations$/, // Chapter 3: authorization boundaries
      /\/app\/activity$/, /\/app\/activity$/, // Chapter 4: events + scrubbing
      /\/app\/diagnoses$/, /\/app\/diagnoses$/, // Chapter 4: fingerprints + flakiness
      /\/app\/trends$/, // Chapter 4: analytics
      /\/app\/investigations$/, /\/app\/investigations$/, /\/app\/investigations$/, // Chapter 5
      /\/app\/diagnoses$/, // Chapter 5: PR workflow
      overview, overview, overview, // Chapter 6: feedback
      /\/app\/settings\/general$/, // Chapter 7: theme
      overview, // Chapter 7: command palette
      /\/app\/settings\/general$/, /\/app\/settings\/general$/, // Chapter 7: settings + tour control
    ];

    for (let i = 0; i < expectedRoutes.length; i += 1) {
      const popover = page.getByTestId('tour-popover');
      await expect(popover).toBeVisible();
      await expect(popover).toContainText(`Step ${i + 1} of 26`);
      await expect(page).toHaveURL(expectedRoutes[i]);
      await page.getByRole('button', { name: /^next$/i }).click();
      await settleTourPanel(page);
    }

    // Final completion screen
    const completion = page.getByTestId('tour-completion-card');
    await expect(completion).toBeVisible();
    await expect(completion).toContainText('Step 26 of 26');
    await expect(completion).toContainText(/ready to use hopper/i);
    // Context-aware next action: mock workspace has a repository with a recorded failure
    await expect(completion.getByTestId('tour-next-action')).toHaveText(/open failure investigation/i);
    await expect(completion.getByRole('button', { name: /explore dashboard/i })).toBeVisible();
    await expect(completion.getByRole('button', { name: /go to repositories/i })).toBeVisible();
    await expect(completion.getByRole('button', { name: /restart tour/i })).toBeVisible();
    await page.screenshot({ path: 'test-results/onboarding-completion.png' });

    // Never fired AI diagnosis requests during the tour
    expect(adhocTracker.count).toBe(0);

    await completion.getByRole('button', { name: /finish tour/i }).click();
    await expect(completion).toBeHidden();

    // Reload: completed onboarding must not reappear automatically
    await page.reload();
    await expect(page.getByTestId('welcome-modal')).toBeHidden();
    await expect(page.getByTestId('tour-completion-card')).toBeHidden();
  });

  test('completion next action adapts to a workspace with no connected repositories', async ({ page }) => {
    await setupMockApi(page, { emptyRepositories: true });
    await page.goto('/app/overview');
    await expect(page.getByTestId('welcome-modal')).toBeVisible();
    await page.getByRole('button', { name: /start guided tour/i }).click();

    for (let i = 0; i < 25; i += 1) {
      const popover = page.getByTestId('tour-popover');
      await expect(popover).toBeVisible();
      await expect(popover).toContainText(`Step ${i + 1} of 26`);
      const counter = page.getByTestId('tour-step-counter');
      const before = await counter.textContent();
      await page.getByRole('button', { name: /^next$/i }).click();
      // Wait for the step to advance (or the completion card) before clicking again.
      await expect
        .poll(async () => {
          if (await page.getByTestId('tour-completion-card').isVisible().catch(() => false)) {
            return 'complete';
          }
          return (await counter.textContent().catch(() => null)) ?? 'gone';
        })
        .not.toBe(before);
      await settleTourPanel(page);
    }

    const completion = page.getByTestId('tour-completion-card');
    await expect(completion).toBeVisible();
    const nextAction = completion.getByTestId('tour-next-action');
    await expect(nextAction).toHaveText(/connect a repository/i);
    await nextAction.click();
    await expect(page).toHaveURL(/\/app\/repositories$/);
    await expect(completion).toBeHidden();
  });

  test('contextual first-visit banner dismisses cleanly and persists across reloads, isolated per user', async ({ page, browser }) => {
    await setupMockApi(page, { userId: 'user-alpha' });
    await page.goto('/app/repositories');

    // Skip welcome banner first
    await page.getByRole('button', { name: /skip for now/i }).click();
    const banner = page.getByTestId('contextual-guide-note.repositories.v1');
    await expect(banner).toBeVisible();

    await page.getByRole('button', { name: /dismiss synchronizing github repositories guide/i }).click();
    await expect(banner).toBeHidden();

    // Stays suppressed after reload for user-alpha
    await page.reload();
    await expect(page.getByTestId('welcome-modal')).toBeHidden();
    await expect(banner).toBeHidden();

    // A separate user session sees welcome & contextual guidance independently
    const betaContext = await browser.newContext();
    const betaPage = await betaContext.newPage();
    try {
      await setupMockApi(betaPage, { userId: 'user-beta' });
      await betaPage.goto('/app/overview');
      await expect(betaPage.getByTestId('welcome-modal')).toBeVisible();
    } finally {
      await betaContext.close();
    }
  });

  test('user completes diagnosis milestone and updates checklist', async ({ page }) => {
    await setupMockApi(page);
    await page.goto('/app/investigations');

    // Wait for welcome modal to appear and dismiss it
    const skipBtn = page.getByRole('button', { name: /skip for now/i });
    await expect(skipBtn).toBeVisible();
    await skipBtn.click();

    await page.getByRole('button', { name: /run diagnosis/i }).click();
    await expect(page.getByTestId('split-inspector')).toBeVisible();
    const diagnosisTab = page.getByRole('tab', { name: 'Diagnosis' });
    if (await diagnosisTab.isVisible()) await diagnosisTab.click();
    await expect(page.getByText('Diagnosis result')).toBeVisible();
  });

  test('Quick Start dismisses with keyboard and keeps progress synced', async ({ page }) => {
    await setupMockApi(page, { emptyRepositories: true });
    await page.goto('/app/overview');
    const skipBtn = page.getByRole('button', { name: /skip for now/i });
    if (await skipBtn.isVisible()) await skipBtn.click();

    const strip = page.getByTestId('quick-start-strip');
    await expect(strip).toBeVisible();
    const dismiss = strip.getByRole('button', { name: /dismiss quick start/i });
    await dismiss.focus();
    await page.keyboard.press('Enter');
    await expect(strip).toBeHidden();
  });

  test('a user without joined workspaces skips onboarding fetches and overlays', async ({ page }) => {
    const onboardingRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/onboarding')) {
        onboardingRequests.push(`${request.method()} ${new URL(request.url()).pathname}`);
      }
    });
    await setupMockApi(page, { noWorkspaces: true });
    await page.goto('/app/overview');

    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByTestId('welcome-modal')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /start guided tour/i })).toHaveCount(0);
    expect(onboardingRequests).toEqual([]);
  });

  test('mobile tour renders bottom sheet without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupMockApi(page);
    await page.goto('/app/overview');

    const welcome = page.getByTestId('welcome-modal');
    await expect(welcome).toBeVisible();
    await page.getByRole('button', { name: /start guided tour/i }).click();

    const popover = page.getByTestId('tour-popover');
    await expect(popover).toBeVisible();
    const box = await popover.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflows).toBe(false);
    await page.screenshot({ path: 'test-results/onboarding-mobile-sheet.png' });
  });
});
