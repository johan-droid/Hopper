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

test.describe('marketing interactions & palette contract', () => {
  test('hero renders immediately and the interactive split inspector switches presets cleanly', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      if (/Failed to load resource/.test(msg.text())) return;
      errors.push(msg.text());
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Find the exact root cause of red CI builds'
    );
    await expect(page.getByRole('link', { name: /connect github/i }).first()).toBeVisible();

    const tsTab = page.getByRole('tab', { name: 'TypeScript Build' });
    const vitestTab = page.getByRole('tab', { name: 'Vitest Flaky' });
    const dockerTab = page.getByRole('tab', { name: 'Docker Exit 1' });

    await expect(tsTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toContainText('AI · 94% Confidence');

    await vitestTab.click();
    await expect(vitestTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toContainText('Flaky · 4x in 7d');

    await dockerTab.click();
    await expect(dockerTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toContainText('Heuristic Fallback');
    await expect(page.getByRole('tabpanel')).toContainText(
      'Provider deadline reached · deterministic rules'
    );

    expect(errors).toEqual([]);
  });

  test('anchor targets clear the sticky header and bento section renders all 7 tiles', async ({
    page,
  }) => {
    await page.goto('/');

    for (const selector of ['#inspector-preview', '#bento-features', '#how-it-works', '#security-architecture']) {
      const margin = await page
        .locator(selector)
        .evaluate((el) => parseFloat(getComputedStyle(el).scrollMarginTop));
      expect(margin, `scroll-margin-top for ${selector}`).toBeGreaterThanOrEqual(64);
    }

    await expect(page.locator('[data-bento-tile]')).toHaveCount(7);
  });

  test('mobile navigation opens, closes on Escape, and restores focus', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'mobile-only interaction');
    await page.goto('/');

    const trigger = page.getByRole('button', { name: 'Open menu' });
    await trigger.click();
    const panel = page.locator('#mobile-menu');
    await expect(panel).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close menu' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
  });

  test('marketing and auth inherit the dashboard accent palette', async ({ page }) => {
    const readAccent = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());

    await page.goto('/');
    expect(await readAccent()).toBe('16 185 129');

    await page.goto('/login');
    expect(await readAccent()).toBe('16 185 129');
  });
});
