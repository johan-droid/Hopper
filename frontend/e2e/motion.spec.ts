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
      // Suppress automatic welcome modal so motion tests focus on explicit interactions.
      window.localStorage.setItem('hopper_onboarding_welcome_dismissed', 'true');
    },
    { session: SESSION, token }
  );

  await page.route('**/api/**', (route) => {
    const url = route.request().url();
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
          workspaces: [{ id: 'ws-1', name: 'Hopper Core', type: 'organization' }],
        }),
      });
    }
    if (url.includes('/api/repositories')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          repositories: [
            {
              id: 'repo-1',
              full_name: 'hopper-org/hopper-engine',
              default_branch: 'main',
              is_active: true,
              workspace_id: 'ws-1',
              created_at: '2026-01-10T00:00:00.000Z',
            },
          ],
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ diagnoses: [], failures: [] }),
    });
  });
};

test.describe('motion system & layered interactions', () => {
  test.beforeEach(async ({ page }) => {
    await seedAuthenticatedShell(page);
  });

  test('sidebar collapse/expand, route transitions, dialog, dropdown, and command palette', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    if (!isMobile) {
      const aside = page.getByRole('complementary', { name: /primary navigation/i });
      const initialBox = await aside.boundingBox();
      expect(initialBox?.width).toBeGreaterThan(200);

      await page.getByRole('button', { name: /collapse sidebar/i }).click();
      await expect
        .poll(async () => (await aside.boundingBox())?.width ?? 0)
        .toBeLessThan(90);

      await page.getByRole('button', { name: /expand sidebar/i }).click();
      await expect
        .poll(async () => (await aside.boundingBox())?.width ?? 0)
        .toBeGreaterThan(200);
    } else {
      await page.getByRole('button', { name: /open navigation/i }).click();
      await expect(page.getByRole('button', { name: /close navigation/i })).toBeVisible();
      await page.getByRole('button', { name: /close navigation/i }).click();
    }

    // Navigate between routes while preserving shell
    if (isMobile) {
      await page.getByRole('button', { name: /open navigation/i }).click();
    }
    await page
      .getByRole('navigation', { name: /primary/i })
      .getByRole('link', { name: 'Repositories' })
      .click();
    await expect(page).toHaveURL(/\/app\/repositories$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Repositories' })).toBeVisible();

    // Dialog open & smooth close via Escape
    await page.getByRole('button', { name: /help and onboarding/i }).click();
    const helpDialog = page.getByRole('dialog', { name: /help & guided onboarding/i });
    await expect(helpDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(helpDialog).toBeHidden();

    // Topbar user menu dropdown open & Escape dismissal
    const userMenuButton = page.locator('[data-tour="user-menu"] button').first();
    await userMenuButton.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    // Command palette open, filter, and Escape close
    await page.getByRole('button', { name: /open command palette/i }).click();
    const palette = page.getByRole('dialog', { name: /command palette/i });
    await expect(palette).toBeVisible();
    await page.keyboard.type('overview');
    await expect(palette.getByRole('option', { name: /overview/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
  });

  test('respects prefers-reduced-motion: reduce without breaking dialogs or navigation', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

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
