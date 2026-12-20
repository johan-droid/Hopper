import { expect, test, type Page } from '@playwright/test';

/**
 * Baselines are generated per project (desktop 1440x900, mobile 390x844) and
 * committed. Run `npm run test:e2e:update` after an intentional visual change.
 */
// Webfonts are self-hosted (next/font/local) but they load asynchronously;
// wait for them so a capture never lands mid-swap.
const settleFonts = (page: Page) =>
  page.evaluate(() => document.fonts.ready.then(() => undefined));

test.describe('visual regression', () => {
  test.beforeEach(async ({ page }) => {
    // No backend in this suite; answer /api locally so rendering is hermetic.
    await page.route('**/api/**', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"success":false,"error":{"code":"unauthorized","message":"e2e_stub"}}',
      })
    );
  });

  test('landing page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[data-bento-tile]')).toHaveCount(7);
    await page.waitForLoadState('networkidle');
    await settleFonts(page);
    await expect(page).toHaveScreenshot('landing.png', { fullPage: true });
  });

  test('sign-in page', async ({ page }) => {
    await page.goto('/login');
    // The sign-in screen is the GitHub-only AuthScreen (no email/password form).
    await expect(page.getByRole('heading', { name: /sign in to hopper/i })).toBeVisible();
    await settleFonts(page);
    await expect(page).toHaveScreenshot('login.png', { fullPage: true });
  });

  test('not-found page', async ({ page }) => {
    await page.goto('/missing-route');
    await expect(page.getByText('404', { exact: true })).toBeVisible();
    await settleFonts(page);
    await expect(page).toHaveScreenshot('not-found.png', { fullPage: true });
  });
});
