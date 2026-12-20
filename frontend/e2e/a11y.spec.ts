import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { setupMockApp } from './support/app-mocks';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const waitForFiniteAnimations = async (page: Page) => {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const animations = document.getAnimations({ subtree: true }).filter((a) => {
      const timing = a.effect?.getComputedTiming();
      return timing && timing.iterations !== Infinity;
    });
    await Promise.allSettled(animations.map((a) => a.finished));
  });
};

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

    await waitForFiniteAnimations(page);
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

    await waitForFiniteAnimations(page);
    const overviewResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(overviewResults.violations).toEqual([]);

    await page.goto('/app/settings/general');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await waitForFiniteAnimations(page);
    const settingsResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(settingsResults.violations).toEqual([]);
  });

  test('command palette keyboard focus trap, Quick Start keyboard dismissal, and accessible copy feedback', async ({
    page,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await setupMockApp(page, { repositories: 'empty', diagnoses: 'empty' });
    await page.goto('/app/overview');

    const strip = page.getByTestId('quick-start-strip');
    await expect(strip).toBeVisible();
    const dismiss = strip.getByRole('button', { name: /dismiss quick start/i });
    await dismiss.focus();
    await page.keyboard.press('Enter');
    await expect(strip).toBeHidden();

    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: /command palette/i });
    await expect(palette).toBeVisible();
    const input = palette.getByRole('textbox', { name: /search commands/i });
    await expect(input).toBeFocused();
    await page.keyboard.press('ArrowDown');
    expect(await palette.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Tab');
    expect(await palette.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();

    await page.goto('/app/investigations');
    await page.getByRole('button', { name: /run diagnosis/i }).click();
    await expect(page.getByTestId('split-inspector')).toBeVisible();
    const diagnosisTab = page.getByRole('tab', { name: 'Diagnosis' });
    if (await diagnosisTab.isVisible()) await diagnosisTab.click();
    await page.getByRole('button', { name: /copy fix prompt/i }).click();
    await expect(
      page.locator('[role="status"]').filter({ hasText: 'Copied to clipboard' }).first()
    ).toBeAttached();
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
      await waitForFiniteAnimations(page);
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations, `WCAG violations on ${route.path}`).toEqual([]);
    }
  });
});
