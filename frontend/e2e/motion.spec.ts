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
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
};

const seedAuthenticatedShell = async (page: Page) => {
  const token = [
    Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        sub: SESSION.user.id,
        login: 'octocat',
        email: SESSION.user.email,
        name: 'Octo Cat',
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url'),
    'e2e',
  ].join('.');

  await page.addInitScript(
    ({ session, token }) => {
      window.localStorage.setItem('hopper.auth', JSON.stringify(session));
      window.localStorage.setItem('hopper_auth_token', token);
      window.localStorage.setItem('hopper_onboarding_welcome_dismissed', 'true');
    },
    { session: SESSION, token }
  );

  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/api/auth/me') || url.includes('/api/auth/session')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          authenticated: true,
          user: { id: SESSION.user.id, email: SESSION.user.email, login: 'octocat', name: 'Octo Cat' },
          profile: {
            id: 'prof-1',
            user_id: SESSION.user.id,
            username: 'octocat',
            role: 'owner',
            current_workspace_id: 'ws-1',
          },
          workspaces: [
            { id: 'ws-1', name: 'Hopper Core', type: 'organization', is_public: false },
            { id: 'ws-2', name: 'Platform Infra', type: 'organization', is_public: false },
          ],
        }),
      });
    }
    if (url.includes('/api/onboarding')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          records: [
            {
              guidance_id: 'welcome.v1',
              guidance_type: 'modal',
              lifecycle_status: 'dismissed',
            },
          ],
        }),
      });
    }
    if (url.includes('/api/health')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'healthy', timestamp: new Date().toISOString() }),
      });
    }
    if (url.includes('/api/workspaces')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaces: [
            { id: 'ws-1', name: 'Hopper Core', type: 'organization', is_public: false },
            { id: 'ws-2', name: 'Platform Infra', type: 'organization', is_public: false },
          ],
        }),
      });
    }
    if (url.includes('/api/auth/sync')) {
      await new Promise((r) => setTimeout(r, 200));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          syncedAt: new Date().toISOString(),
          user: { id: SESSION.user.id, login: 'octocat' },
          workspaceId: 'ws-1',
          stats: { organizationsSynced: 1, repositoriesSynced: 2 },
          organizations: [],
          repositories: [],
        }),
      });
    }
    if (url.includes('/api/repositories')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          count: 2,
          repositories: [
            {
              id: 'repo-1',
              org_id: 'org-1',
              github_repo_id: 101,
              full_name: 'hopper-org/hopper-engine',
              default_branch: 'main',
              is_active: true,
              workspace_id: 'ws-1',
              created_at: '2026-01-10T00:00:00.000Z',
            },
            {
              id: 'repo-2',
              org_id: 'org-1',
              github_repo_id: 102,
              full_name: 'hopper-org/hopper-web',
              default_branch: 'main',
              is_active: true,
              workspace_id: 'ws-1',
              created_at: '2026-01-12T00:00:00.000Z',
            },
          ],
        }),
      });
    }
    if (url.includes('/api/diagnoses')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          diagnoses: [
            {
              id: 'diag-1',
              repoFullName: 'hopper-org/hopper-engine',
              errorCategory: 'test_timeout',
              rootCauseClues: 'Playwright worker timed out waiting for database readiness.',
              flakinessScore: 24,
              createdAt: new Date().toISOString(),
            },
          ],
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, failures: [] }),
    });
  });
};

test.describe('motion system & runtime interactions', () => {
  test.beforeEach(async ({ page }) => {
    await seedAuthenticatedShell(page);
  });

  test('covers navigation, sidebar, workspace selector, menus, dialogs, charts, repos, and toasts', async ({
    page,
    isMobile,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    // 1. Overview time-range change updates chart title
    await page.getByRole('button', { name: '30 days' }).click();
    await expect(page.getByText('Failure activity (30 days)')).toBeVisible();

    // 2. Getting Started checklist expand & collapse
    const checklistToggle = page.getByRole('button', {
      name: /expand getting started checklist/i,
    });
    if (await checklistToggle.isVisible()) {
      await checklistToggle.click();
      await expect(page.locator('#getting-started-tasks')).toHaveAttribute('aria-hidden', 'false');
      await page.getByRole('button', { name: /collapse getting started checklist/i }).click();
      await expect(page.locator('#getting-started-tasks')).toHaveAttribute('aria-hidden', 'true');
    }

    // 3. Sidebar collapse/expand & workspace selector
    if (!isMobile) {
      const aside = page.getByRole('complementary', { name: /primary navigation/i });
      const initialBox = await aside.boundingBox();
      expect(initialBox?.width).toBeGreaterThan(200);

      // Sidebar size changes are animated in the default motion mode.
      const sidebarTransition = await aside.evaluate((el) =>
        parseFloat(getComputedStyle(el).transitionDuration)
      );
      expect(sidebarTransition).toBeGreaterThan(0.1);

      // Workspace selector animated dropdown
      const wsTrigger = page.getByRole('button', { name: /active workspace/i });
      await wsTrigger.click();
      const wsListbox = page.getByRole('listbox', { name: /workspaces/i });
      await expect(wsListbox).toBeVisible();
      await page.waitForTimeout(320);
      await page.screenshot({ path: 'test-results/motion-workspace-menu.png' });
      await wsListbox.getByRole('option', { name: /platform infra/i }).click();
      await expect(wsListbox).toBeHidden();
      await expect(wsTrigger).toBeFocused();

      await page.getByRole('button', { name: /collapse sidebar/i }).click();
      await expect.poll(async () => (await aside.boundingBox())?.width ?? 0).toBeLessThan(90);
      await page.waitForTimeout(320);
      await page.screenshot({ path: 'test-results/motion-sidebar-collapsed.png' });

      await page.getByRole('button', { name: /expand sidebar/i }).click();
      await expect.poll(async () => (await aside.boundingBox())?.width ?? 0).toBeGreaterThan(200);
    } else {
      await page.getByRole('button', { name: /open navigation/i }).click();
      await expect(page.getByRole('button', { name: /close navigation/i })).toBeVisible();
      await page.getByRole('button', { name: /close navigation/i }).click();
    }

    // 4. Navigate to Repositories, search, sort, and trigger sync
    if (isMobile) {
      await page.getByRole('button', { name: /open navigation/i }).click();
    }
    await page
      .getByRole('navigation', { name: /primary/i })
      .getByRole('link', { name: 'Repositories' })
      .click();
    await expect(page).toHaveURL(/\/app\/repositories$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Repositories' })).toBeVisible();

    await page.getByRole('searchbox', { name: /filter repositories/i }).fill('hopper-web');
    await expect(page.getByText('1 of 2 repositories')).toBeVisible();
    await page.getByRole('searchbox', { name: /filter repositories/i }).fill('');

    await page.getByRole('button', { name: /sync with github/i }).click();
    await expect(page.getByText('GitHub Sync Complete')).toBeVisible();
    await page.waitForTimeout(320);
    await page.screenshot({ path: 'test-results/motion-toast.png' });
    await page.getByRole('button', { name: /dismiss notification: github sync complete/i }).click();
    await expect(page.getByText('GitHub Sync Complete')).toBeHidden();

    // 5. Navigate to Pipeline Activity & Diagnosis History
    if (isMobile) {
      await page.getByRole('button', { name: /open navigation/i }).click();
    }
    await page
      .getByRole('navigation', { name: /primary/i })
      .getByRole('link', { name: 'Pipeline Activity' })
      .click();
    await expect(page).toHaveURL(/\/app\/activity$/);

    if (isMobile) {
      await page.getByRole('button', { name: /open navigation/i }).click();
    }
    await page
      .getByRole('navigation', { name: /primary/i })
      .getByRole('link', { name: 'Diagnosis History' })
      .click();
    await expect(page).toHaveURL(/\/app\/diagnoses$/);

    // Expand & collapse a diagnostic row if present
    const diagToggle = page.getByRole('main').locator('button[aria-expanded]').first();
    if (await diagToggle.isVisible()) {
      await diagToggle.click();
      await expect(diagToggle).toHaveAttribute('aria-expanded', 'true');
      await diagToggle.click();
      await expect(diagToggle).toHaveAttribute('aria-expanded', 'false');
    }

    // 6. Dialog open, Escape close, and focus restoration
    const helpBtn = page.getByRole('button', { name: /help and onboarding/i });
    await helpBtn.click();
    const helpDialog = page.getByRole('dialog', { name: /help & guided onboarding/i });
    await expect(helpDialog).toBeVisible();
    await page.waitForTimeout(320);
    await page.screenshot({ path: 'test-results/motion-modal-open.png' });
    // Page scroll is locked while the modal is mounted.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.overflow))
      .toBe('hidden');
    await page.keyboard.press('Escape');
    await expect(helpDialog).toBeHidden();
    await expect(helpBtn).toBeFocused();
    // Scroll is restored once the exit animation unmounts the modal.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.overflow))
      .not.toBe('hidden');

    // 7. Account menu open & Escape dismissal with focus restoration
    const userMenuButton = page.locator('[data-tour="user-menu"] button').first();
    await userMenuButton.click();
    const menu = page.getByRole('menu', { name: /account menu/i });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(userMenuButton).toBeFocused();

    // 8. Command palette open, filter, and Escape close
    const paletteTrigger = page.getByRole('button', { name: /open command palette/i });
    await paletteTrigger.click();
    const palette = page.getByRole('dialog', { name: /command palette/i });
    await expect(palette).toBeVisible();
    await page.keyboard.type('overview');
    await expect(palette.getByRole('option', { name: /overview/i })).toBeVisible();
    await page.waitForTimeout(320);
    await page.screenshot({ path: 'test-results/motion-command-palette.png' });
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
    await expect(paletteTrigger).toBeFocused();

    expect(consoleErrors).toEqual([]);
  });

  test('respects prefers-reduced-motion: reduce across overlays and navigation', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    // Spatial transitions collapse to an instant state change.
    const reducedSidebarTransition = await page
      .locator('aside')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
    expect(reducedSidebarTransition).toBeLessThanOrEqual(0.001);

    await page.getByRole('button', { name: /help and onboarding/i }).click();
    const helpDialog = page.getByRole('dialog', { name: /help & guided onboarding/i });
    await expect(helpDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(helpDialog).toBeHidden();

    await page.getByRole('button', { name: /open command palette/i }).click();
    const palette = page.getByRole('dialog', { name: /command palette/i });
    await expect(palette).toBeVisible();
    await palette.getByRole('option', { name: /repositories/i }).first().click();
    await expect(page).toHaveURL(/\/app\/repositories$/);
    await expect(palette).toBeHidden();
  });
});
