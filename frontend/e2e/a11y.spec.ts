import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { setupMockApp } from './support/app-mocks';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.describe('Accessibility audit (axe-core)', () => {
  test('login page has no automated WCAG A/AA violations', async ({ page }) => {
    await page.route('**/api/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          authenticated: false,
          user: null,
          profile: null,
          workspaces: [],
        }),
      })
    );
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });

  test('authenticated overview and settings shell have no automated WCAG A/AA violations', async ({
    page,
  }) => {
    await setupMockApp(page);
    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    // Wait for the main data-driven regions to settle before scanning.
    await expect(page.getByText('Failure activity')).toBeVisible();

    const overviewResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(overviewResults.violations).toEqual([]);

    await page.goto('/app/settings/general');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    const settingsResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(settingsResults.violations).toEqual([]);
  });

  test('remaining primary authenticated routes have no automated WCAG A/AA violations', async ({
    page,
  }) => {
    await setupMockApp(page, { onboardingComplete: true });

    const routes: Array<{ path: string; heading: string }> = [
      { path: '/app/activity', heading: 'Pipeline activity' },
      { path: '/app/diagnoses', heading: 'Diagnosis History' },
      { path: '/app/investigations', heading: 'Investigations' },
      { path: '/app/repositories', heading: 'Repositories' },
      { path: '/app/trends', heading: 'Reliability' },
      { path: '/app/integrations', heading: 'Integrations' },
    ];

    for (const route of routes) {
      await page.goto(route.path);
      await expect(page.getByRole('heading', { level: 1, name: route.heading })).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations, `WCAG violations on ${route.path}`).toEqual([]);
    }
  });
});
