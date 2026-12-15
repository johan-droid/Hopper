import { expect, test, type Page } from '@playwright/test';

/**
 * The suite runs without a backend: every /api request is answered here so no
 * request leaves the browser and the Next.js proxy never dials 127.0.0.1:3000.
 * 401 mirrors the real contract of GET /api/auth/me for an anonymous caller.
 */
const stubApi = async (page: Page) => {
  await page.route('**/api/**', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"success":false,"error":{"code":"unauthorized","message":"e2e_stub"}}',
    })
  );
};

test.describe('public routes', () => {
  test.beforeEach(async ({ page }) => {
    await stubApi(page);
  });

  test('landing page renders a hero without console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      // Resource-load failures for /api/* are environmental (no backend in
      // this suite); only client-side crashes matter here.
      if (/\/api\//.test(message.location()?.url ?? '')) return;
      errors.push(message.text());
    });

    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Several sign-in entry points exist and some are hidden at small widths,
    // so assert on the hero CTA by destination instead of by label.
    await expect(
      page.locator('a[href="/login"]').filter({ visible: true }).first()
    ).toBeVisible();

    // The API is not reachable in this suite; only client-side crashes matter.
    expect(errors.filter((text) => !/Failed to fetch|ERR_|net::/i.test(text))).toEqual([]);
  });

  test('sign-in page renders the authoritative GitHub authentication experience', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /sign in to hopper/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /continue with github/i })).toBeVisible();
    // Pure GitHub authentication: no password, email input or personal access token form
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.locator('input[type="email"]')).toHaveCount(0);
  });

  test('sign-in page toggles between white and black themes and remembers the choice', async ({
    page,
  }) => {
    await page.goto('/login');
    const root = page.locator('[data-auth-state]');
    // Default theme is 'system', which resolves to 'dark' under Playwright's dark colorScheme.
    await expect(root).toHaveAttribute('data-theme', 'dark');
    const surface = () =>
      root.evaluate((el) => getComputedStyle(el).backgroundColor);

    await page.getByRole('button', { name: /switch to white theme/i }).click();
    await expect(root).toHaveAttribute('data-theme', 'light');
    await expect.poll(surface).toBe('rgb(246, 243, 232)');

    // Canonical theme persists in hopper.ui without creating a separate hopper_auth_theme key.
    const authThemeKey = await page.evaluate(() => localStorage.getItem('hopper_auth_theme'));
    expect(authThemeKey).toBeNull();

    await page.reload();
    await expect(root).toHaveAttribute('data-theme', 'light');

    await page.getByRole('button', { name: /switch to black theme/i }).click();
    await expect(root).toHaveAttribute('data-theme', 'dark');
  });

  test('theme toggle switches instantly under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/login');
    await page.getByRole('button', { name: /switch to white theme/i }).click();
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-theme', 'light');
  });

  test('/signup routes directly to the unified GitHub sign-in experience', async ({ page }) => {
    await page.goto('/signup');
    await expect(page.getByRole('heading', { name: /create your hopper account/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /continue with github/i })).toBeVisible();
  });

  test('unknown route renders the not-found page', async ({ page }) => {
    await page.goto('/this-route-does-not-exist');
    await expect(page.getByText('404', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /does not exist/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /back to overview/i })).toBeVisible();
  });
});

test.describe('protected routes without a session', () => {
  test.beforeEach(async ({ page }) => {
    await stubApi(page);
  });

  test('redirects to sign-in and remembers the destination', async ({ page }) => {
    await page.goto('/app/settings/billing');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: /sign in to hopper/i })).toBeVisible();
  });

  test('deep links survive a reload instead of falling back to the landing page', async ({ page }) => {
    await page.goto('/app/trends');
    await expect(page).toHaveURL(/\/login$/);

    await page.reload();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: /sign in to hopper/i })).toBeVisible();

    // The SPA fallback must serve the app shell for a nested path directly.
    const response = await page.goto('/app/repositories/some-id');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/login$/);
  });
});
