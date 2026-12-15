import { expect, test, type Page } from '@playwright/test';

const blockBackend = async (page: Page) => {
  await page.route('**/api/**', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'stubbed' } }),
    })
  );
};

test.beforeEach(async ({ page }) => {
  await blockBackend(page);
});

test.describe('authentication experience', () => {
  test('login renders its entrance and the GitHub action is available', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
    const cta = page.getByRole('button', { name: /continue with github/i });
    await expect(cta).toBeVisible();
    await expect(cta).toBeEnabled();
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'idle');

    // Entrance settles to fully visible content.
    await expect
      .poll(() => page.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el).opacity))
      .toBe('1');
  });

  test('OAuth error shows an alert and the button stays retryable', async ({ page }) => {
    await page.goto('/login?error=access_denied');
    // Scope to our notice; Next renders its own route-announcer role="alert".
    const alert = page.locator('main p[role="alert"]');
    await expect(alert).toContainText(/authorization was cancelled/i);
    await expect(page.getByRole('button', { name: /continue with github/i })).toBeEnabled();
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'error');
  });

  test('authorization exchange shows a busy state, then restores the button on failure', async ({
    page,
  }) => {
    // Hold the code exchange: this is the one auth phase with real duration.
    await page.unroute('**/api/**');
    await page.route('**/api/auth/github/callback**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: { message: 'exchange failed' } }),
      });
    });

    await page.goto('/login?code=test-code&state=test-state');

    const button = page.getByRole('button', { name: /finishing sign-in/i });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'exchanging');

    // Failure lands in the alert and the action becomes retryable again.
    await expect(page.locator('main p[role="alert"]')).toContainText(/exchange failed/i);
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'error');
    const retry = page.getByRole('button', { name: /continue with github/i });
    await expect(retry).toBeEnabled();
    await expect(retry).toHaveAttribute('aria-busy', 'false');
  });

  test('signup shares the screen and switches mode without a hard reload', async ({ page }) => {
    await page.goto('/signup');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your Hopper account.' })
    ).toBeVisible();

    await page.getByRole('link', { name: /already have an account/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
  });

  test('a URL-supplied token is ignored and never persisted', async ({ page }) => {
    await page.goto('/login?token=forged-session-token');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'idle');

    // The legacy /auth gateway must not accept the same handoff either.
    await page.goto('/auth?token=forged-session-token');
    await expect(page.getByRole('heading', { name: /welcome to hopper/i })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();
  });

  test('a legacy localStorage token is purged and ignored when the server session is anonymous', async ({
    page,
  }) => {
    await page.unroute('**/api/**');
    await page.route('**/api/**', (route) => {
      if (new URL(route.request().url()).pathname === '/api/auth/session') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, authenticated: false, user: null, profile: null, workspaces: [] }),
        });
      }
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'stubbed' } }),
      });
    });

    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'forged', login: 'forged', exp: Math.floor(Date.now() / 1000) + 3600 })
    ).toString('base64url');
    const forged = `${header}.${payload}.sig`;

    await page.addInitScript((token) => {
      window.localStorage.setItem('hopper_auth_token', token);
    }, forged);

    await page.goto('/app/overview');
    await expect(page).toHaveURL(/\/(login|signup)/);
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();
  });

  test('reduced motion keeps the authentication content visible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
    await expect(page.getByRole('button', { name: /continue with github/i })).toBeVisible();
  });
});
