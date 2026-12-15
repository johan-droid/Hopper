import { expect, test } from '@playwright/test';
import { setupMockApp } from './support/app-mocks';

test.describe('URL-backed list state and dynamic reduced motion', () => {
  test('persists filters, search, sorting across reload and browser back/forward', async ({ page }) => {
    await setupMockApp(page, { onboardingComplete: true });

    // Activity filters -> URL params -> reload -> back/forward
    await page.goto('/app/activity');
    await page.locator('#activity-status').selectOption('failed');
    await expect(page).toHaveURL(/status=failed/);

    await page.locator('#activity-range').selectOption('7d');
    await expect(page).toHaveURL(/status=failed/);
    await expect(page).toHaveURL(/range=7d/);

    await page.reload();
    await expect(page.locator('#activity-status')).toHaveValue('failed');
    await expect(page.locator('#activity-range')).toHaveValue('7d');

    await page.goBack();
    await expect(page.locator('#activity-range')).toHaveValue('30d');

    await page.goForward();
    await expect(page.locator('#activity-range')).toHaveValue('7d');

    // Repositories sort & search -> URL params -> reload
    await page.goto('/app/repositories');
    await page.getByRole('button', { name: /repository/i }).click();
    await expect(page).toHaveURL(/dir=desc/);

    const repoSearch = page.getByLabel('Filter repositories');
    await repoSearch.fill('acme');
    await expect(page).toHaveURL(/q=acme/);

    await page.reload();
    await expect(page.getByLabel('Filter repositories')).toHaveValue('acme');

    // Overview window selector -> URL params -> reload -> back/forward
    await page.goto('/app/overview');
    await page.getByRole('button', { name: '30 days' }).click();
    await expect(page).toHaveURL(/window=30/);
    await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
    await page.goBack();
    await expect(page.getByRole('button', { name: '14 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('verifies repository sort transition and diagnosis row collapsible interaction', async ({ page }) => {
    await setupMockApp(page, { onboardingComplete: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await page.goto('/app/repositories');
    const sortBtn = page.getByRole('button', { name: /repository/i });
    const sortTh = sortBtn.locator('xpath=ancestor::th[1]');
    await expect(sortTh).toHaveAttribute('aria-sort', 'ascending');
    const arrowDuration = await sortBtn.locator('svg').evaluate((el) => {
      return parseFloat(getComputedStyle(el).transitionDuration || '0');
    });
    expect(arrowDuration).toBeGreaterThan(0);
    await sortBtn.click();
    await expect(sortTh).toHaveAttribute('aria-sort', 'descending');

    await page.goto('/app/diagnoses');
    const firstRowBtn = page.locator('ul.divide-y > li > button').first();
    await expect(firstRowBtn).toHaveAttribute('aria-expanded', 'false');
    await firstRowBtn.click();
    await expect(firstRowBtn).toHaveAttribute('aria-expanded', 'true');
  });

  test('reacts dynamically to prefers-reduced-motion changes during an active tour', async ({ page }) => {
    await setupMockApp(page, { onboardingComplete: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/app/overview');

    await page.getByRole('button', { name: /help and onboarding/i }).click();
    await page.getByTestId('help-hub-modal').getByRole('button', { name: /restart guided tour/i }).click();
    const spotlight = page.getByTestId('tour-spotlight');
    await expect(spotlight).toBeVisible();
    await expect(spotlight).toHaveClass(/duration-panel/);

    // Switch OS preference while tour is active
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(spotlight).toHaveClass(/transition-opacity/);

    // Switch back to normal motion while tour is active
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(spotlight).toHaveClass(/duration-panel/);
  });
});
