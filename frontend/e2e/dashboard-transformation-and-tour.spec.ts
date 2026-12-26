import { expect, test, type Page } from '@playwright/test';
import { setupMockApp } from './support/app-mocks';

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

async function setupDashboardMock(page: Page, options: { skipInitialWelcome?: boolean } = {}) {
  const onboardingRecords: any[] = options.skipInitialWelcome
    ? [
        {
          guidanceId: 'welcome.v1',
          guidanceVersion: 1,
          type: 'welcome',
          status: 'completed',
        },
        {
          guidanceId: 'workspace-tour.v1',
          guidanceVersion: 4,
          type: 'tour',
          status: 'completed',
        },
      ]
    : [];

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
          user: { id: SESSION.user.id, email: SESSION.user.email, login: 'octocat', name: 'Grace Hopper' },
          profile: {
            id: 'prof-1',
            user_id: SESSION.user.id,
            username: 'octocat',
            full_name: 'Grace Hopper',
            role: 'owner',
            current_workspace_id: 'ws-1',
          },
          workspaces: [{ id: 'ws-1', name: 'Hopper Core', type: 'team', owner_id: 'prof-1', is_public: false }],
        }),
      });
    }

    if (url.includes('/api/workspaces/ws-1/members')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          members: [
            {
              user_id: 'prof-1',
              username: 'octocat',
              role: 'owner',
              joined_at: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      });
    }

    if (url.includes('/api/workspaces')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaces: [{ id: 'ws-1', name: 'Hopper Core', type: 'team', owner_id: 'prof-1', is_public: false }],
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
        body: JSON.stringify({
          success: true,
          count: 1,
          repositories: [
            {
              id: 'repo-1',
              org_id: 'org-1',
              workspace_id: 'ws-1',
              github_repo_id: 101,
              full_name: 'octocat/hopper-demo',
              default_branch: 'main',
              is_active: true,
              created_at: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      });
    }

    if (url.includes('/api/diagnose/history')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: 0, diagnoses: [] }),
      });
    }

    if (url.includes('/api/onboarding')) {
      if (method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, records: onboardingRecords }),
        });
      }
      if (method === 'PUT') {
        const body = req.postDataJSON() as any;
        const idx = onboardingRecords.findIndex((r) => r.guidanceId === body.guidanceId);
        if (idx >= 0) onboardingRecords[idx] = { ...onboardingRecords[idx], ...body };
        else onboardingRecords.push(body);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, record: body }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    }

    if (url.includes('/api/feedback/notifications')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, notifications: [], unreadCount: 0 }),
      });
    }

    if (url.includes('/api/feedback')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, items: [], total: 0 }),
      });
    }

    if (url.includes('/api/organizations')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, organizations: [] }),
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

test.describe('dashboard transformation & interactive system tour', () => {
  test('welcome modal displays pixel-art mascot & duration, and settings restarts tour', async ({ page }) => {
    await setupDashboardMock(page);
    await page.goto('/app/overview');

    const welcome = page.getByTestId('welcome-modal');
    await expect(welcome).toBeVisible();
    await expect(welcome).toContainText('Interactive Field Tour');
    await expect(welcome).toContainText('~6 min');

    // Skip welcome, navigate to Settings -> General, restart tour from Settings
    await page.getByRole('button', { name: /skip for now/i }).click();
    await expect(welcome).toBeHidden();

    await page.goto('/app/settings/general');
    const restartBtn = page.getByTestId('settings-restart-tour');
    await expect(restartBtn).toBeVisible();
    await restartBtn.click();

    const popover = page.getByTestId('tour-popover');
    await expect(popover).toBeVisible();
    await expect(page.getByTestId('tour-step-counter')).toContainText('Step 1 of 26');
    await expect(page).toHaveURL(/\/app\/overview$/);
  });

  test('renders core authenticated routes without overflow, browser errors, or hydration mismatches across viewports', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });

    await setupDashboardMock(page, { skipInitialWelcome: true });

    const routes = [
      '/app/overview',
      '/app/repositories',
      '/app/activity',
      '/app/investigations',
      '/app/diagnoses',
      '/app/trends',
      '/app/integrations',
      '/app/settings/general',
      '/app/settings/members',
      '/app/settings/security',
      '/dashboard/feedback',
    ];

    const viewports = [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile-320', width: 320, height: 568 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of routes) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.locator('main').waitFor({ state: 'visible' });
        await page.waitForTimeout(150);
        const overflows = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflows, `Horizontal overflow on ${route} at ${vp.name}`).toBe(false);
      }
    }

    // Capture verification screenshots at desktop (1440x900) and mobile (375x812)
    const screenshotRoutes = [
      ['overview', '/app/overview'],
      ['repositories', '/app/repositories'],
      ['activity', '/app/activity'],
      ['investigations', '/app/investigations'],
      ['diagnoses', '/app/diagnoses'],
      ['trends', '/app/trends'],
      ['integrations', '/app/integrations'],
      ['settings', '/app/settings/general'],
      ['settings-members', '/app/settings/members'],
      ['settings-security', '/app/settings/security'],
      ['feedback', '/dashboard/feedback'],
    ] as const;

    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [slug, route] of screenshotRoutes) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page
        .waitForFunction(() => document.querySelectorAll('.animate-pulse').length === 0, { timeout: 2500 })
        .catch(() => undefined);
      await page.waitForTimeout(200);
      await page.screenshot({ path: `test-results/screenshots/dashboard-redesign/${slug}-desktop.png` });
    }

    await page.setViewportSize({ width: 375, height: 812 });
    for (const [slug, route] of [
      ['overview', '/app/overview'],
      ['repositories', '/app/repositories'],
      ['activity', '/app/activity'],
      ['investigations', '/app/investigations'],
      ['settings', '/app/settings/general'],
    ] as const) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page
        .waitForFunction(() => document.querySelectorAll('.animate-pulse').length === 0, { timeout: 2500 })
        .catch(() => undefined);
      await page.waitForTimeout(200);
      await page.screenshot({ path: `test-results/screenshots/dashboard-redesign/${slug}-mobile.png` });
    }

    expect(consoleErrors, 'Browser console errors on authenticated core routes').toEqual([]);
    expect(pageErrors, 'Uncaught browser errors on authenticated core routes').toEqual([]);
    expect(
      [...consoleErrors, ...pageErrors].filter((message) =>
        /hydration|did not match|server html|react error #418/i.test(message)
      ),
      'React hydration mismatches on authenticated core routes'
    ).toEqual([]);
  });

  test('settings navigation renders one ordered segmented row with a visible active pill', async ({
    page,
  }) => {
    await setupMockApp(page);
    await page.goto('/app/settings/general', { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const nav = page.getByRole('navigation', { name: 'Settings sections' });
    await expect(nav).toBeVisible();
    const links = nav.getByRole('link');
    await expect(links).toHaveCount(5);
    const labels = ['General', 'Members', 'Security', 'Integrations', 'Feedback'];
    for (let i = 0; i < labels.length; i += 1) {
      await expect(links.nth(i)).toHaveText(labels[i]);
    }
    await expect(nav).not.toContainText('Workspace');
    await expect(nav).not.toContainText('Team');
    await expect(nav).not.toContainText('Connections & support');

    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await page.goto('/app/settings/security', { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });

      const boxes = await links.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, right: r.right, y: Math.round(r.y), height: r.height };
        })
      );
      for (const box of boxes.slice(1)) {
        expect(Math.abs(box.y - boxes[0].y)).toBeLessThanOrEqual(1);
      }

      const scroller = page.getByTestId('settings-tabs-scroller');
      const scrollerBox = await scroller.boundingBox();
      const activeBox = await links.nth(2).boundingBox();
      expect(scrollerBox).not.toBeNull();
      expect(activeBox).not.toBeNull();
      if (scrollerBox && activeBox) {
        expect(activeBox.x).toBeGreaterThanOrEqual(scrollerBox.x - 1);
        expect(activeBox.x + activeBox.width).toBeLessThanOrEqual(
          scrollerBox.x + scrollerBox.width + 1
        );
      }

      const pill = scroller.locator('[data-sliding-pill]');
      await expect(pill).toHaveCount(1);

      const overflows = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflows).toBe(false);
    }
  });

  test('keeps dashboard surface cards inside mobile and tablet viewports', async ({ page }) => {
    await setupMockApp(page);
    const cases = [
      { name: 'overview@390', route: '/app/overview', width: 390, height: 844 },
      { name: 'settings@390', route: '/app/settings/general', width: 390, height: 844 },
      { name: 'repository-detail@768', route: '/app/repositories/repo-1', width: 768, height: 1024 },
      { name: 'trends@390', route: '/app/trends', width: 390, height: 844 },
    ];

    for (const c of cases) {
      await page.setViewportSize({ width: c.width, height: c.height });
      await page.goto(c.route, { waitUntil: 'domcontentloaded' });
      await page.locator('main .surface').first().waitFor({ state: 'visible' });
      await page.waitForTimeout(500);
      const clipped = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        return Array.from(document.querySelectorAll('main .surface'))
          .map((el) => ({ el, rect: el.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0)
          .filter(({ rect }) => rect.right > vw + 1 || rect.left < -1)
          .map(
            ({ el, rect }) =>
              `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} left=${Math.round(
                rect.left
              )} right=${Math.round(rect.right)} vw=${vw}`
          );
      });
      expect(clipped, `${c.name} must not clip surface cards past the viewport`).toEqual([]);
    }
  });
});
