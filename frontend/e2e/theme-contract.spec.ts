import { expect, test } from '@playwright/test';
import { setupMockApp } from './support/app-mocks';

/** Both surfaces must expose the same semantic token names, with each surface's own palette. */
test.describe('semantic theme contract', () => {
  test('landing exposes shared semantic tokens with its own palette', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('hopper.ui', JSON.stringify({ state: { theme: 'dark' }, version: 0 }));
    });
    await page.goto('/');

    const tokens = await page.locator('.hop-landing').evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        canvas: style.getPropertyValue('--surface-canvas').trim(),
        text: style.getPropertyValue('--text-primary').trim(),
        border: style.getPropertyValue('--border-subtle').trim(),
        accent: style.getPropertyValue('--accent').trim(),
      };
    });

    expect(tokens).toEqual({
      canvas: '10 20 15',
      text: '246 243 232',
      border: '246 243 232',
      accent: '16 185 129',
    });
  });

  test('console exposes the same token names with the console palette', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('hopper.ui', JSON.stringify({ state: { theme: 'dark' }, version: 0 }));
    });
    await setupMockApp(page, { onboardingComplete: true });
    await page.goto('/app/overview');

    const tokens = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        canvas: style.getPropertyValue('--surface-canvas').trim(),
        text: style.getPropertyValue('--text-primary').trim(),
        border: style.getPropertyValue('--border-subtle').trim(),
        accent: style.getPropertyValue('--accent').trim(),
      };
    });

    expect(tokens).toEqual({
      canvas: '8 17 12',
      text: '243 241 229',
      border: '236 232 213',
      accent: '16 185 129',
    });
  });
});
