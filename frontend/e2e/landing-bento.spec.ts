import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { setupMockApp } from './support/app-mocks';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const stubAnonymousApi = async (page: Page) => {
  await page.route('**/api/**', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"success":false,"error":{"code":"unauthorized","message":"e2e_stub"}}',
    })
  );
};

const setStoredTheme = async (page: Page, theme: 'dark' | 'light') => {
  await page.addInitScript((value) => {
    localStorage.setItem('hopper.ui', JSON.stringify({ state: { theme: value }, version: 0 }));
  }, theme);
};

const collectRuntimeErrors = (page: Page) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (/\/api\//.test(msg.location()?.url ?? '')) return;
    if (/Failed to load resource/.test(msg.text())) return;
    consoleErrors.push(msg.text());
  });

  return { consoleErrors, pageErrors };
};

test.describe('Landing Bento Box UI spec', () => {
  test('passes WCAG A/AA axe-core, heading hierarchy, and zero errors in dark mode', async ({
    page,
  }) => {
    await stubAnonymousApi(page);
    await setStoredTheme(page, 'dark');
    const { consoleErrors, pageErrors } = collectRuntimeErrors(page);

    await page.goto('/');
    await expect(page.locator('.lp-root')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

    const levels = await page.locator('h1, h2, h3, h4, h5, h6').evaluateAll((els) =>
      els.map((el) => Number(el.tagName.slice(1)))
    );
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i] - levels[i - 1], `heading skip ${levels[i - 1]} -> ${levels[i]}`).toBeLessThanOrEqual(1);
    }

    const tokens = await page.locator('.lp-root').evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        bg: style.getPropertyValue('--lp-bg').trim().toUpperCase(),
        surface: style.getPropertyValue('--lp-surface').trim().toUpperCase(),
        accent: style.getPropertyValue('--lp-accent').trim().toUpperCase(),
        accentFg: style.getPropertyValue('--lp-accent-fg').trim().toUpperCase(),
      };
    });
    expect(tokens).toEqual({
      bg: '#09090B',
      surface: '#111114',
      accent: '#10B981',
      accentFg: '#042F2E',
    });

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
    expect(consoleErrors.filter((t) => /hydrat|#418|did not match/i.test(t))).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('passes WCAG A/AA axe-core and exact light-mode tokens', async ({ page }) => {
    await stubAnonymousApi(page);
    await setStoredTheme(page, 'light');
    const { consoleErrors, pageErrors } = collectRuntimeErrors(page);

    await page.goto('/');
    await expect(page.locator('.lp-root')).toHaveAttribute('data-theme', 'light');

    const tokens = await page.locator('.lp-root').evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        bg: style.getPropertyValue('--lp-bg').trim().toUpperCase(),
        surface: style.getPropertyValue('--lp-surface').trim().toUpperCase(),
        terminal: style.getPropertyValue('--lp-terminal').trim().toUpperCase(),
        accent: style.getPropertyValue('--lp-accent').trim().toUpperCase(),
        accentFg: style.getPropertyValue('--lp-accent-fg').trim().toUpperCase(),
      };
    });
    expect(tokens).toEqual({
      bg: '#FAFAFA',
      surface: '#FFFFFF',
      terminal: '#0E1015',
      accent: '#047857',
      accentFg: '#FFFFFF',
    });

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('renders 7 non-overlapping flush Bento tiles and zero horizontal overflow across 390/768/1440', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'runs explicit viewport matrix in desktop project');
    await stubAnonymousApi(page);

    const viewports = [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ];

    for (const theme of ['dark', 'light'] as const) {
      await setStoredTheme(page, theme);
      for (const vp of viewports) {
        await page.setViewportSize(vp);
        await page.goto('/');
        await expect(page.locator('.lp-root')).toHaveAttribute('data-theme', theme);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow, `overflow at ${vp.width}x${vp.height} (${theme})`).toBeLessThanOrEqual(0);

        const tiles = page.locator('[data-bento-tile]');
        await expect(tiles).toHaveCount(7);
        await expect(tiles.first()).toBeVisible();
        await expect
          .poll(
            () =>
              tiles.evaluateAll((els) =>
                els.every((el) => {
                  const r = el.getBoundingClientRect();
                  return r.width > 100 && r.height > 120;
                })
              ),
            { message: `bento tiles settled at ${vp.width}x${vp.height} (${theme})` }
          )
          .toBe(true);
        const rects = await tiles.evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
          })
        );

        for (let i = 0; i < rects.length; i++) {
          expect(rects[i].w, `tile ${i} width at ${vp.width}`).toBeGreaterThan(100);
          expect(rects[i].h, `tile ${i} height at ${vp.width}`).toBeGreaterThan(120);
          for (let j = i + 1; j < rects.length; j++) {
            const overlapX = Math.min(rects[i].right, rects[j].right) - Math.max(rects[i].x, rects[j].x);
            const overlapY = Math.min(rects[i].bottom, rects[j].bottom) - Math.max(rects[i].y, rects[j].y);
            expect(
              overlapX > 1 && overlapY > 1,
              `tile ${i} overlaps tile ${j} at ${vp.width}x${vp.height}`
            ).toBe(false);
          }
        }

        if (vp.width === 1440) {
          // Row 1 (0,1), Row 2 (2,3), Row 3 (4,5,6) must sit flush at top & bottom.
          expect(Math.abs(rects[0].y - rects[1].y)).toBeLessThanOrEqual(1);
          expect(Math.abs(rects[0].bottom - rects[1].bottom)).toBeLessThanOrEqual(1);
          expect(Math.abs(rects[2].y - rects[3].y)).toBeLessThanOrEqual(1);
          expect(Math.abs(rects[2].bottom - rects[3].bottom)).toBeLessThanOrEqual(1);
          expect(Math.abs(rects[4].y - rects[5].y)).toBeLessThanOrEqual(1);
          expect(Math.abs(rects[5].y - rects[6].y)).toBeLessThanOrEqual(1);
          expect(Math.abs(rects[4].bottom - rects[6].bottom)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test('supports keyboard tab navigation and accessible clipboard copy feedback', async ({
    page,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await stubAnonymousApi(page);
    await page.goto('/');

    const tsTab = page.getByRole('tab', { name: 'TypeScript Build' });
    await tsTab.focus();
    await page.keyboard.press('ArrowRight');
    const vitestTab = page.getByRole('tab', { name: 'Vitest Flaky' });
    await expect(vitestTab).toBeFocused();
    await expect(vitestTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toContainText('auth-session.spec.ts');

    await page.keyboard.press('ArrowRight');
    const dockerTab = page.getByRole('tab', { name: 'Docker Exit 1' });
    await expect(dockerTab).toBeFocused();
    await expect(page.getByRole('tabpanel')).toContainText('Heuristic Fallback');

    await page.getByRole('button', { name: 'Copy Fix Prompt' }).click();
    await expect(
      page.locator('#inspector-preview [role="status"]').filter({ hasText: 'Copied' })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Copy Prompt' }).click();
    await expect(
      page.locator('#bento-features [role="status"]').filter({ hasText: 'Copied' })
    ).toBeAttached();
  });

  test('shows Open Dashboard in navbar when visitor has an active session', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop navbar assertion');
    await setupMockApp(page, { onboardingComplete: true });
    await page.goto('/');

    await expect(page.locator('header').getByRole('link', { name: 'Open Dashboard' })).toHaveAttribute(
      'href',
      '/app/overview'
    );
    await expect(page.locator('header').getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  });
});
