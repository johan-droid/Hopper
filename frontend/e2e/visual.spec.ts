import { expect, test, type Page } from '@playwright/test';
import { FAILURE_ID, REPO_ID, setupMockApp } from './support/app-mocks';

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

/**
 * Authenticated dashboard baselines. These use deterministic fixtures from
 * `support/app-mocks.ts`, a pinned clock (so relative timestamps never drift),
 * and reduced motion (so entrance animations settle before capture).
 */
test.describe('authenticated visual regression', () => {
  test.use({ reducedMotion: 'reduce' });

  const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW);
  });

  async function pinTheme(page: Page, theme: 'dark' | 'light') {
    await page.addInitScript((selected) => {
      window.localStorage.setItem(
        'hopper.ui',
        JSON.stringify({ state: { theme: selected }, version: 0 })
      );
    }, theme);
  }

  async function openDashboard(page: Page, path: string, heading: string) {
    await setupMockApp(page, { onboardingComplete: true });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.locator('main .animate-pulse')).toHaveCount(0);
    await settleFonts(page);
  }

  test('dashboard dark mode (desktop and mobile projects)', async ({ page }) => {
    await pinTheme(page, 'dark');
    await openDashboard(page, '/app/overview', 'Overview');
    await expect(page.getByTestId('health-hero')).toBeVisible();
    await expect(page.getByText('Failure activity')).toBeVisible();
    await expect(page).toHaveScreenshot('dashboard-dark.png', { fullPage: true });
  });

  test('dashboard light mode', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop-only baseline; mobile dashboard is covered by the dark capture.');
    await pinTheme(page, 'light');
    await openDashboard(page, '/app/overview', 'Overview');
    await expect(page.getByTestId('health-hero')).toBeVisible();
    await expect(page.getByText('Failure activity')).toBeVisible();
    await expect(page).toHaveScreenshot('dashboard-light.png', { fullPage: true });
  });

  test('repository page', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop-only baseline.');
    await pinTheme(page, 'dark');
    await openDashboard(page, `/app/repositories/${REPO_ID}`, 'acme-eng/core-api');
    await expect(page.getByText('CI Suite').first()).toBeVisible();
    await expect(page).toHaveScreenshot('repository.png', { fullPage: true });
  });

  test('activity issue list', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop-only baseline.');
    await pinTheme(page, 'dark');
    await openDashboard(page, '/app/activity', 'Pipeline Activity');
    await expect(page.getByText('CI Suite').first()).toBeVisible();
    await expect(page).toHaveScreenshot('activity.png', { fullPage: true });
  });

  test('failure details and diagnostic view', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop-only baseline.');
    await pinTheme(page, 'dark');
    await openDashboard(page, `/app/failures/${FAILURE_ID}`, 'CI Suite · integration-tests');
    await expect(page.getByText('Pipeline execution summary')).toBeVisible();
    await expect(page.getByTestId('log-viewer')).toBeVisible();
    await expect(page).toHaveScreenshot('failure-details.png', { fullPage: true });
  });

  test('log viewer component', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop-only baseline.');
    await pinTheme(page, 'dark');
    await openDashboard(page, `/app/failures/${FAILURE_ID}`, 'CI Suite · integration-tests');
    const viewer = page.getByTestId('log-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer).toHaveScreenshot('log-viewer.png');
  });

  test('onboarding welcome overlay', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop-only baseline.');
    await pinTheme(page, 'dark');
    await setupMockApp(page, { onboardingComplete: false });
    await page.goto('/app/overview');
    await expect(page.getByTestId('welcome-modal')).toBeVisible();
    await settleFonts(page);
    await expect(page).toHaveScreenshot('onboarding-overlay.png');
  });

});
