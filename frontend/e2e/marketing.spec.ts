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

test.describe('marketing motion & interactions', () => {
  test('hero sequence runs once and the demonstration reaches a complete diagnosis', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      // The test stubs /api/** with 503; browser-level fetch noise is expected.
      if (/Failed to load resource/.test(msg.text())) return;
      errors.push(msg.text());
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Read the diagnosis');
    // The primary action is available from the first frame.
    await expect(page.getByRole('link', { name: /start free with github/i }).first()).toBeVisible();

    // Nothing is hidden by the entrance sequence once it settles.
    await expect
      .poll(() =>
        page.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe('1');

    const demo = page.locator('[data-demo-stage]');
    await demo.scrollIntoViewIfNeeded();
    await expect(demo).toHaveAttribute('data-demo-state', 'running');
    await expect
      .poll(async () => Number(await demo.getAttribute('data-demo-stage')), { timeout: 8_000 })
      .toBeGreaterThan(0);
    await expect(demo).toHaveAttribute('data-demo-state', 'complete', { timeout: 10_000 });
    await expect(demo.getByText(/illustrative diagnosis from a sample run/i)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('sections reveal once, FAQ accordion is keyboard operable, and anchors clear the header', async ({
    page,
  }) => {
    await page.goto('/');
    // Wait for hydration to settle, then scroll like a visitor would.
    const pricingHeading = page.locator('#pricing h2').first();
    await pricingHeading.scrollIntoViewIfNeeded();
    await expect(page.locator('#pricing').getByText('Pays for itself the first week.')).toBeVisible();
    // The reveal completed: the heading is fully opaque (it starts at 0).
    await expect
      .poll(() => pricingHeading.evaluate((el) => getComputedStyle(el).opacity))
      .toBe('1');

    // Anchor targets are offset below the fixed header.
    const margin = await page
      .locator('#pricing')
      .evaluate((el) => parseFloat(getComputedStyle(el).scrollMarginTop));
    expect(margin).toBeGreaterThanOrEqual(64);

    const question = page.getByRole('button', {
      name: /what happens to secrets in my logs/i,
    });
    await question.scrollIntoViewIfNeeded();
    await expect(question).toHaveAttribute('aria-expanded', 'false');
    await question.click();
    await expect(question).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('region', { name: /what happens to secrets/i })).toBeVisible();
    // Keyboard activation toggles it closed again.
    await question.focus();
    await page.keyboard.press('Enter');
    await expect(question).toHaveAttribute('aria-expanded', 'false');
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

  test('reduced motion keeps every section visible and the demo settled', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /start free with github/i }).first()).toBeVisible();

    const demo = page.locator('[data-demo-stage]');
    await expect(demo).toHaveAttribute('data-demo-state', 'complete');
    await demo.scrollIntoViewIfNeeded();
    await expect(demo.getByText(/suggested fix/i)).toBeVisible();

    const question = page.getByRole('button', { name: /will it spam our pull requests/i });
    await question.scrollIntoViewIfNeeded();
    await question.click();
    await expect(question).toHaveAttribute('aria-expanded', 'true');
  });

  test('marketing and auth inherit the dashboard accent palette', async ({ page }) => {
    // Regression guard: these pages once shipped a scoped warm palette that
    // diverged from the dashboard. The accent must resolve to the shared token.
    const readAccent = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());

    await page.goto('/');
    expect(await readAccent()).toBe('16 185 129');

    await page.goto('/login');
    expect(await readAccent()).toBe('16 185 129');
  });
});
