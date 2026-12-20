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

const stubAuthErrors = async (page: Page) => {
  await page.route('**/api/**', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'stubbed' } }),
    })
  );
};

test.describe('Auth & Dashboard tactile hyper-animation suite', () => {
  test('Auth /login split-stage renders cleanly in dark and light modes with 0 axe violations', async ({
    page,
    isMobile,
  }) => {
    await stubAuthErrors(page);

    for (const theme of ['dark', 'light'] as const) {
      await page.addInitScript((value) => {
        localStorage.setItem('hopper.ui', JSON.stringify({ state: { theme: value }, version: 0 }));
      }, theme);
      await page.goto('/login');
      await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-theme', theme);
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `overflow on /login (${theme})`).toBeLessThanOrEqual(0);

      if (!isMobile) {
        await expect(page.getByRole('tab', { name: '1. HMAC Webhook' })).toBeVisible();
        await page.getByRole('tab', { name: '2. Secret Scrubber' }).click();
        await expect(page.getByRole('tabpanel')).toContainText('[REDACTED_GITHUB_TOKEN]');
        await page.getByRole('tab', { name: '3. Split Diagnosis' }).click();
        await expect(page.getByRole('tabpanel')).toContainText('split-inspector.tsx');
      }

      await waitForFiniteAnimations(page);
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations, `axe violations on /login (${theme})`).toEqual([]);
    }
  });

  test('Auth /login handles 409 ACCOUNT_IDENTITY_CONFLICT recovery alert', async ({ page }) => {
    await page.route('**/api/auth/github/callback**', (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: {
            code: 'ACCOUNT_IDENTITY_CONFLICT',
            message: 'Account already linked',
          },
        }),
      })
    );
    await page.route('**/api/**', (route) => {
      if (route.request().url().includes('/callback')) return route.fallback();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, authenticated: false, user: null, profile: null, workspaces: [] }),
      });
    });

    await page.goto('/login?code=conflict-code&state=s1');
    const alert = page.locator('main p[role="alert"]');
    await expect(alert).toContainText(/already linked to a different hopper account/i);
    await expect(alert).toHaveClass(/hp-alert-enter/);
  });

  test('Dashboard sidebar sliding rail, filter pills, Quick Start collapse, Cmd+K, evidence flash & copy', async ({
    page,
    isMobile,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await setupMockApp(page, { repositories: 'empty', diagnoses: 'empty' });
    await page.goto('/app/overview');

    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    // Quick Start collapses cleanly on Dismiss
    const strip = page.getByTestId('quick-start-strip');
    await expect(strip).toBeVisible();
    await strip.getByRole('button', { name: /dismiss quick start/i }).click();
    await expect(strip).toBeHidden();

    // Overview quick filter pill glides cleanly
    const filterGroup = page.getByRole('group', { name: 'Quick failure filter' });
    const flakyPill = filterGroup.getByRole('button', { name: 'Flaky' });
    await flakyPill.click();
    await expect(flakyPill).toHaveAttribute('aria-pressed', 'true');
    const allPill = filterGroup.getByRole('button', { name: 'All' });
    await allPill.click();
    await expect(allPill).toHaveAttribute('aria-pressed', 'true');

    // Cmd+K palette opens with hp-pop-in and closes on Escape
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: /command palette/i });
    await expect(palette).toBeVisible();
    await expect(palette).toHaveClass(/hp-pop-in/);
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();

    // Navigate via sidebar (or direct on mobile) to Investigations & test evidence flash + copy
    if (!isMobile) {
      const nav = page.locator('aside nav');
      await expect(nav.locator('[data-sliding-pill]')).toBeVisible();
      await nav.getByRole('link', { name: 'Investigations' }).click();
    } else {
      await page.goto('/app/investigations');
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Investigations' })).toBeVisible();
    await page.getByRole('button', { name: /run diagnosis/i }).click();
    await expect(page.getByTestId('split-inspector')).toBeVisible();

    // Click first cited evidence button -> flashes left log line
    const evidenceBtn = page.locator('[data-testid="split-inspector"] button').filter({ hasText: /^L\d+/ }).first();
    if (await evidenceBtn.isVisible()) {
      await evidenceBtn.click();
      await expect(page.locator('[data-flashing="true"]').first()).toBeVisible();
    }

    const diagnosisTab = page.getByRole('tab', { name: 'Diagnosis' });
    if (await diagnosisTab.isVisible()) await diagnosisTab.click();
    await page.getByRole('button', { name: /copy fix prompt/i }).click();
    await expect(
      page.locator('[role="status"]').filter({ hasText: 'Copied to clipboard' }).first()
    ).toBeAttached();
  });

  test('Reduced motion preserves full click functionality without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setupMockApp(page, { onboardingComplete: true });
    await page.goto('/app/overview');

    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await page.getByRole('group', { name: 'Quick failure filter' }).getByRole('button', { name: 'Failed' }).click();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: /command palette/i })).toBeVisible();
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });

  test('Light-mode overview & sidebar pass axe contrast and clicking one nav item pulses only that item', async ({
    page,
    isMobile,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.addInitScript(() => {
      localStorage.setItem('hopper.ui', JSON.stringify({ state: { theme: 'light' }, version: 0 }));
    });
    await setupMockApp(page, { onboardingComplete: true });
    await page.goto('/app/overview');

    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await waitForFiniteAnimations(page);

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations, 'axe violations on /app/overview (light)').toEqual([]);

    if (!isMobile) {
      const nav = page.locator('aside nav');
      const sidebarBg = await page.locator('aside.hop-sidebar').evaluate(
        (el) => getComputedStyle(el).backgroundColor
      );
      expect(sidebarBg).toBe('rgb(255, 255, 255)');

      const targetLink = nav.getByRole('link', { name: 'Investigations' });
      const otherLink = nav.getByRole('link', { name: 'Overview' });
      await targetLink.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
      await expect(targetLink.locator('.hp-pulse-ring')).toHaveCount(1);
      await expect(otherLink.locator('.hp-pulse-ring')).toHaveCount(0);
    }

    expect(errors).toEqual([]);
  });
});
