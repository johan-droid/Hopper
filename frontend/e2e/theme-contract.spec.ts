import { expect, test } from '@playwright/test';
import { setupMockApp } from './support/app-mocks';

/** Both surfaces must share the unified Obsidian / White + Emerald semantic tokens. */
test.describe('semantic theme contract', () => {
  test('landing exposes unified Obsidian/Emerald palette tokens', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('hopper.ui', JSON.stringify({ state: { theme: 'dark' }, version: 0 }));
    });
    await page.goto('/');

    const tokens = await page.locator('.lp-root').evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        bg: style.getPropertyValue('--lp-bg').trim(),
        text: style.getPropertyValue('--lp-text').trim(),
        accent: style.getPropertyValue('--lp-accent').trim(),
        canvas: style.getPropertyValue('--surface-canvas').trim(),
        primary: style.getPropertyValue('--text-primary').trim(),
        border: style.getPropertyValue('--border-subtle').trim(),
        consoleAccent: style.getPropertyValue('--accent').trim(),
      };
    });

    expect(tokens).toEqual({
      bg: '#09090B',
      text: '#F4F4F6',
      accent: '#10B981',
      canvas: '9 9 11',
      primary: '244 244 246',
      border: '255 255 255',
      consoleAccent: '16 185 129',
    });
  });

  test('console exposes the same Obsidian/Emerald token contract in dark and light modes', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('hopper.ui')) {
        localStorage.setItem('hopper.ui', JSON.stringify({ state: { theme: 'dark' }, version: 0 }));
      }
    });
    await setupMockApp(page, { onboardingComplete: true });
    await page.goto('/app/overview');

    const darkTokens = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        canvas: style.getPropertyValue('--surface-canvas').trim(),
        text: style.getPropertyValue('--text-primary').trim(),
        border: style.getPropertyValue('--border-subtle').trim(),
        accent: style.getPropertyValue('--accent').trim(),
      };
    });

    expect(darkTokens).toEqual({
      canvas: '9 9 11',
      text: '244 244 246',
      border: '255 255 255',
      accent: '16 185 129',
    });

    // Switch through the real theme control so Zustand persists the change cleanly.
    await page.getByRole('button', { name: 'Change theme' }).click();
    await page.getByRole('menuitemradio', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const lightTokens = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        canvas: style.getPropertyValue('--surface-canvas').trim(),
        text: style.getPropertyValue('--text-primary').trim(),
        border: style.getPropertyValue('--border-subtle').trim(),
        accent: style.getPropertyValue('--accent').trim(),
      };
    });

    expect(lightTokens).toEqual({
      canvas: '250 250 250',
      text: '9 9 11',
      border: '9 9 11',
      accent: '4 120 87',
    });
  });
});
