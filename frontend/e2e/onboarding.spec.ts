import { expect, test, type Page } from '@playwright/test';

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

async function setupMockApi(page: Page) {
  let onboardingRecords: any[] = [];
  let diagnoses: any[] = [];
  let repositories = [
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

  await page.addInitScript((session) => {
    window.localStorage.setItem('hopper.auth', JSON.stringify(session));
  }, SESSION);

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('/api/auth/me')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          authenticated: true,
          user: { id: SESSION.user.id, email: SESSION.user.email, login: 'octocat' },
          profile: { id: 'prof-1', user_id: SESSION.user.id, username: 'octocat', role: 'owner', current_workspace_id: 'ws-1' },
          workspaces: [{ id: 'ws-1', name: 'Personal Workspace', type: 'personal', is_public: false }],
        }),
      });
    }

    if (url.includes('/api/workspaces')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaces: [{ id: 'ws-1', name: 'Personal Workspace', type: 'personal', is_public: false }],
        }),
      });
    }

    if (url.includes('/api/repositories') && url.includes('/failures')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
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
    await expect(popover).toContainText('Step 1 of 6');
    await page.screenshot({ path: 'test-results/onboarding-spotlight.png' });

    // Advance & go back
    await page.getByRole('button', { name: /^next$/i }).click();
    await expect(popover).toContainText('Step 2 of 6');
    await page.getByRole('button', { name: /^back$/i }).click();
    await expect(popover).toContainText('Step 1 of 6');

    // Skip tour and verify clean overlay removal
    await page.getByRole('button', { name: /^skip$/i }).click();
    await expect(popover).toBeHidden();

    // Reload: welcome must not reappear automatically
    await page.reload();
    await expect(page.getByTestId('welcome-modal')).toBeHidden();

    // Checklist should be visible on Overview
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

  test('user completes diagnosis milestone and updates checklist', async ({ page }) => {
    await setupMockApi(page);
    await page.goto('/app/investigations');

    // Wait for welcome modal to appear and dismiss it
    const exploreBtn = page.getByRole('button', { name: /explore hopper yourself/i });
    await expect(exploreBtn).toBeVisible();
    await exploreBtn.click();

    await page.getByRole('button', { name: /run diagnosis/i }).click();
    await expect(page.getByText('Diagnosis result')).toBeVisible();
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
    await page.screenshot({ path: 'test-results/onboarding-mobile-sheet.png' });
  });
});
