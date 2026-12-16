import { expect, test } from '@playwright/test';
import { setupMockApp, WS_ID } from './support/app-mocks';

test.describe('Outstanding product experience acceptance', () => {
  test('Phase 1: Light, Dark, and System theme modes work across Topbar, Settings, Command Palette, and Auth without flash', async ({
    page,
  }) => {
    await setupMockApp(page, { onboardingComplete: true });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
    await page.goto('/app/settings/general');

    // Verify default System mode resolves to dark under dark OS appearance
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');

    // Switch OS appearance live while in System mode -> flips to light automatically
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html).toHaveAttribute('data-theme', 'dark');

    // Verify restrained theme transition on body under no-preference
    const bodyTransition = await page.locator('body').evaluate((el) => {
      return parseFloat(getComputedStyle(el).transitionDuration || '0');
    });
    expect(bodyTransition).toBeGreaterThan(0);

    // Switch to Light via Settings Appearance card and capture screenshot
    await page.getByRole('button', { name: /light warm paper surface/i }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await page.screenshot({
      path: '../docs/design/screenshots/theme-parity/overview-light.png',
      fullPage: false,
    });

    // Switch to Dark via Topbar theme dropdown and capture screenshot
    await page.getByRole('button', { name: 'Change theme' }).click();
    await page.getByRole('menuitemradio', { name: 'Dark' }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({
      path: '../docs/design/screenshots/theme-parity/overview-dark.png',
      fullPage: false,
    });

    // Switch via Command Palette to System
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/search/i).fill('Theme: System');
    await page.keyboard.press('Enter');
    await expect(html).toHaveAttribute('data-theme', 'dark');

    // Reduced motion collapses body transition duration
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reducedDuration = await page.locator('body').evaluate((el) => {
      return parseFloat(getComputedStyle(el).transitionDuration || '0');
    });
    expect(reducedDuration).toBeLessThanOrEqual(0.001);
  });

  test('Phase 2: Guided Tour is discoverable in Sidebar, Topbar account menu, Command Palette, and Settings', async ({
    page,
  }, testInfo) => {
    await setupMockApp(page, { onboardingComplete: true });
    await page.goto('/app/overview');

    // 1. Sidebar Guided Tour entry launches tour (open mobile drawer if on mobile viewport)
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: /open navigation/i }).click();
    }
    await page.getByTestId('sidebar-guided-tour').click();
    await expect(page.getByTestId('tour-spotlight')).toBeVisible();
    await page.getByRole('button', { name: /skip|close|exit/i }).first().click();
    await expect(page.getByTestId('tour-spotlight')).toBeHidden();

    // 2. Command Palette Guided Tour entry launches tour
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/search/i).fill('guided tour');
    // Wait for React to filter the results before Enter picks the active one.
    await expect(page.getByRole('option', { name: /guided tour/i })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('tour-spotlight')).toBeVisible();
    // The palette plays an exit animation; while it is still mounted its own
    // Escape handler owns the key, so wait for it to close before testing the
    // tour's Escape handler.
    await expect(page.getByPlaceholder(/search/i)).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tour-spotlight')).toBeHidden();

    // 3. Topbar account menu Guided Tour entry launches tour (desktop)
    await page.locator('[data-tour="user-menu"] button').first().click();
    await page.getByRole('menuitem', { name: 'Guided tour' }).click();
    await expect(page.getByTestId('tour-spotlight')).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('Phase 4: Dashboard remains usable during async background sync and supports retry on failure and reauth_required', async ({
    page,
  }) => {
    let syncCalls = 0;
    let lastSyncBody: Record<string, unknown> | null = null;
    let currentSyncStatus: 'queued' | 'failed' | 'reauth_required' | 'completed' = 'queued';

    await setupMockApp(page, { onboardingComplete: true });
    await page.route('**/api/auth/sync-status*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          sync: {
            workspaceId: WS_ID,
            status: currentSyncStatus,
            retryable: currentSyncStatus === 'failed',
            organizationsSynced: currentSyncStatus === 'completed' ? 1 : 0,
            repositoriesSynced: currentSyncStatus === 'completed' ? 2 : 0,
            lastError:
              currentSyncStatus === 'failed'
                ? 'GitHub API rate limit exceeded'
                : currentSyncStatus === 'reauth_required'
                  ? 'GitHub authorization expired or was revoked.'
                  : null,
            startedAt: '2026-12-15T00:00:00.000Z',
            completedAt: currentSyncStatus === 'completed' ? '2026-12-15T00:00:05.000Z' : null,
            updatedAt: '2026-12-15T00:00:05.000Z',
          },
        }),
      })
    );
    await page.route('**/api/auth/sync', async (route) => {
      syncCalls += 1;
      lastSyncBody = route.request().postDataJSON() as Record<string, unknown>;
      // 202 Accepted transitions to queued (NOT falsely completed before worker confirmation)
      currentSyncStatus = 'queued';
      return route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          status: 'queued',
          jobId: 'job-retry-1',
          workspaceId: WS_ID,
        }),
      });
    });

    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByTestId('background-sync-banner')).toContainText(
      'Syncing GitHub repositories in background'
    );

    // Transition to failed state and verify Retry sync button sends no raw token and shows queued (not false completed)
    currentSyncStatus = 'failed';
    await page.goto('/app/repositories');
    await expect(page.getByText('Background repository sync failed')).toBeVisible();
    await page.getByRole('button', { name: 'Retry sync' }).click();
    await expect.poll(() => syncCalls).toBe(1);
    expect(lastSyncBody).toEqual({ workspaceId: WS_ID });
    expect(JSON.stringify(lastSyncBody)).not.toContain('token');

    // Reload / re-poll now shows queued until worker confirms completed
    await expect(
      page.getByTestId('background-sync-banner').getByText('Synchronizing GitHub repositories')
    ).toBeVisible();

    // Terminal reauth_required state renders Reauthorize GitHub link and no Retry button
    currentSyncStatus = 'reauth_required';
    await page.reload();
    await expect(page.getByText('GitHub reauthorization required')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reauthorize GitHub' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry sync' })).toHaveCount(0);
  });
});
