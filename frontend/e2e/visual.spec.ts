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
    // Landing sections fade in via IntersectionObserver Reveal components:
    // server HTML is visible, hydration arms them (below-fold ones flip to
    // data-visible=false), and each reveals the first time it intersects.
    // A fullPage capture never scrolls, so scroll every still-hidden section
    // into view — retrying covers sections that hydrate after we pass them.
    await page.waitForFunction(() =>
      Boolean(document.querySelector('[data-visible="false"]'))
    );
    await page.evaluate(() =>
      new Promise<void>((resolve, reject) => {
        let attempts = 0;
        const revealNext = () => {
          const hidden = Array.from(
            document.querySelectorAll('[data-visible="false"]')
          ) as HTMLElement[];
          if (hidden.length === 0) return resolve();
          if (++attempts > 80) {
            return reject(new Error(`${hidden.length} sections never revealed`));
          }
          hidden[0].scrollIntoView({ block: 'center' });
          window.setTimeout(revealNext, 100);
        };
        revealNext();
      })
    );
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('[data-visible]')).every(
        (el) => el.getAttribute('data-visible') === 'true'
      )
    );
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
