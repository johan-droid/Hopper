import { expect, test, type Page } from '@playwright/test';

/** Wait for finite tour panel animations so layout measurements are stable. */
async function settleTourPanel(page: Page) {
  const popover = page.getByTestId('tour-popover');
  if ((await popover.count()) === 0) return;
  await popover.evaluate(async (el) => {
    await Promise.all(
      el.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined))
    );
  });
}

const USER_ID = '00000000-0000-4000-8000-000000000001';

const SESSION = {
  access_token: 'e2e-fake-access-token',
  refresh_token: 'e2e-fake-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: {
    id: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'engineer@example.com',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    phone: '',
    confirmed_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-01-01T00:00:00.000Z',
    app_metadata: { provider: 'github', providers: ['github'] },
    user_metadata: { user_name: 'octocat' },
    identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
};

/**
 * Mock API for tour-chapter coverage. Mirrors onboarding.spec.ts's harness:
 * fully local, deterministic, never calls AI providers.
 */
export async function setupTourMockApi(page: Page) {
  let onboardingRecords: any[] = [];
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('/api/auth/me') || url.includes('/api/auth/session')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          authenticated: true,
          user: { id: USER_ID, email: SESSION.user.email, login: 'octocat' },
          profile: {
            id: `prof-${USER_ID}`,
            user_id: USER_ID,
            username: 'octocat',
            role: 'owner',
            current_workspace_id: 'ws-1',
          },
          workspaces: [{ id: 'ws-1', name: 'Personal Workspace', type: 'personal', is_public: false }],
        }),
      });
    }

    if (url.includes('/api/workspaces')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaces: [{ id: 'ws-1', name: 'Personal Workspace', type: 'personal', is_public: false }],
        }),
      });
    }

    if (url.includes('/api/repositories') && url.includes('/failures')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, repoId: 'repo-1', failureCount: 0, failures: [] }),
      });
    }

    if (url.includes('/api/repositories')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          count: 1,
          repositories: [
            {
              id: 'repo-1',
              org_id: 'org-1',
              workspace_id: 'ws-1',
              github_repo_id: 101,
              full_name: 'octocat/hopper-demo',
              default_branch: 'main',
              is_active: true,
            },
          ],
        }),
      });
    }

    if (url.includes('/api/diagnose/history')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: 0, diagnoses: [] }),
      });
    }

    if (url.includes('/api/onboarding/reset') && method === 'POST') {
      onboardingRecords = [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, clearedCount: 1 }),
      });
    }

    if (url.includes('/api/onboarding')) {
      if (method === 'PUT') {
        const body = req.postDataJSON();
        const rec = {
          guidance_id: body.guidanceId,
          guidance_version: body.guidanceVersion ?? 1,
          lifecycle_status: body.lifecycleStatus,
          workspace_id: body.workspaceId ?? null,
          expires_at: body.expiresAt ?? null,
        };
        onboardingRecords = onboardingRecords.filter((r) => r.guidance_id !== rec.guidance_id);
        onboardingRecords.push(rec);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, record: rec }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, records: onboardingRecords }),
      });
    }

    if (url.includes('/api/health')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'healthy',
          service: 'Hopper API',
          version: '1.0.0',
          dependencies: {
            database: { isHealthy: true, latencyMs: 3 },
            coordination: { isHealthy: true, latencyMs: 1 },
            queue: { isHealthy: true, backend: 'postgres', pending: 0 },
          },
        }),
      });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
  });
}

/** Marks the welcome prompt as already handled so it does not cover the tour. */
export async function seedCompletedOnboarding(page: Page, tourVersion = 4) {
  // The app scopes local onboarding records by session profile id
  // (`prof-<userId>`), matching the auth/me mock in setupTourMockApi.
  await page.addInitScript(
    ({ storageUserId, tourVersion: v }) => {
      const now = new Date().toISOString();
      const record = (guidance_id: string, guidance_version: number) => ({
        id: `rec-${guidance_id}`,
        user_profile_id: storageUserId,
        workspace_id: null,
        guidance_id,
        guidance_version,
        lifecycle_status: 'completed',
        first_shown_at: now,
        last_shown_at: now,
        completed_at: now,
        dismissed_at: null,
        expires_at: null,
        updated_at: now,
      });
      const records = [record('welcome.v1', 1), record('workspace-tour.v1', v)];
      window.localStorage.setItem(
        `hopper.onboarding.v1.${storageUserId}.global`,
        JSON.stringify(records)
      );
    },
    { storageUserId: `prof-${USER_ID}`, tourVersion }
  );
}

/** Spotlight-dependent checks require the sidebar (desktop viewport). */
function skipWithoutSidebar(page: Page) {
  test.skip((page.viewportSize()?.width ?? 0) < 640, 'spotlight targets live in the desktop sidebar');
}

async function launchTourFromWelcome(page: Page) {
  await page.goto('/app/overview');
  await expect(page.getByTestId('welcome-modal')).toBeVisible();
  await page.getByRole('button', { name: /start guided tour/i }).click();
  const popover = page.getByTestId('tour-popover');
  await expect(popover).toBeVisible();
  return popover;
}

test.describe('guided tour chapters, context awareness & lifecycle', () => {
  test('chapter segments, chapter eyebrow, and skip-chapter navigation', async ({ page }) => {
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);

    // 7 chapter segments render as the progress bar
    await expect(page.getByTestId('tour-chapter-segment')).toHaveCount(7);
    await expect(popover).toContainText('Chapter 1 of 7 · Welcome to Hopper');
    await expect(page.getByTestId('tour-announcer')).toContainText('Step 1 of 26');

    // Clicking the Chapter 3 segment jumps to its first step (connect repositories)
    await popover.locator('[data-testid="tour-chapter-segment"]').nth(2).click();
    await expect(page).toHaveURL(/\/app\/repositories$/);
    await expect(popover).toContainText('Chapter 3 of 7 · Repositories & GitHub');
    await expect(popover).toContainText('Connecting repositories');

    // Skip chapter lands on the first step of Chapter 4
    await page.getByTestId('tour-skip-chapter').click();
    await expect(page).toHaveURL(/\/app\/activity$/);
    await expect(popover).toContainText('Chapter 4 of 7 · Failure Intelligence');
    await expect(popover).toContainText('How CI events enter Hopper');

    await page.screenshot({ path: 'test-results/tour-chapter-step-desktop.png' });
  });

  test('chapter overview navigator lists chapters, jumps, and Escape closes it before the tour', async ({ page }) => {
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);

    await page.getByTestId('tour-chapter-button').click();
    const overview = page.getByTestId('tour-chapter-overview');
    await expect(overview).toBeVisible();
    await expect(overview.getByTestId('tour-chapter-item')).toHaveCount(7);
    await page.screenshot({ path: 'test-results/tour-chapter-overview.png' });

    // Jump to the last chapter (Personalization & Productivity)
    await overview.getByTestId('tour-chapter-item').nth(6).click();
    await expect(page).toHaveURL(/\/app\/settings\/general$/);
    await expect(popover).toContainText('Chapter 7 of 7 · Personalization & Productivity');
    // Allow cross-route target spotlight to settle before re-opening the chapter navigator.
    await expect(page.getByTestId('tour-spotlight')).toBeVisible();

    // Escape closes the navigator without ending the tour
    await page.getByTestId('tour-chapter-button').click();
    await expect(page.getByTestId('tour-chapter-overview')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tour-chapter-overview')).toBeHidden();
    await expect(popover).toBeVisible();

    // Arrow keys still navigate within the chapter
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('tour-announcer')).toContainText('Step 23 of 26');
  });

  test('handles a target that never mounts via its fallback hint and continues', async ({ page }) => {
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);

    // Jump to Chapter 5 (Diagnosis & Developer Workflow)
    await page.getByTestId('tour-chapter-button').click();
    await page.getByTestId('tour-chapter-overview').getByTestId('tour-chapter-item').nth(4).click();
    await expect(page).toHaveURL(/\/app\/investigations$/);

    // Step 17 spotlights the diagnosis result, which does not exist until a
    // diagnosis actually runs. The tour must show its fallback hint, not break.
    await page.getByRole('button', { name: /^next$/i }).click();
    await page.getByRole('button', { name: /^next$/i }).click();
    await expect(popover).toContainText('Step 17 of 26');
    await expect(popover).toContainText(/diagnosis result appears on this page/i);

    // The tour remains fully navigable
    await page.getByRole('button', { name: /^next$/i }).click();
    await expect(popover).toContainText('Step 18 of 26');
  });

  test('spotlight backdrop stays non-blocking: the command palette works during the tour', async ({ page }) => {
    skipWithoutSidebar(page);
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);
    await expect(page.getByTestId('tour-spotlight')).toBeVisible();

    // Open the command palette while the tour is active
    await page.getByRole('button', { name: /open command palette/i }).click();
    const palette = page.getByRole('dialog', { name: /command palette/i });
    await expect(palette).toBeVisible();

    // Escape closes the palette, not the tour
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
    await expect(popover).toBeVisible();

    // Arrow navigation still works after returning focus to the tour
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('tour-announcer')).toContainText('Step 2 of 26');
  });

  test('repositions the spotlight after a viewport resize without clipping', async ({ page }) => {
    skipWithoutSidebar(page);
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);
    await expect(page.getByTestId('tour-spotlight')).toBeVisible();

    await page.setViewportSize({ width: 800, height: 640 });
    await page.waitForTimeout(300);
    const spotlight = page.getByTestId('tour-spotlight');
    await expect(spotlight).toBeVisible();
    const box = await spotlight.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(801);
      expect(box.y + box.height).toBeLessThanOrEqual(641);
    }
    // Popover must remain inside the viewport too
    const popBox = await popover.boundingBox();
    expect(popBox).not.toBeNull();
    if (popBox) {
      expect(popBox.x).toBeGreaterThanOrEqual(0);
      expect(popBox.x + popBox.width).toBeLessThanOrEqual(800);
    }
  });

  test('reduced motion collapses tour animations to fades', async ({ page }) => {
    skipWithoutSidebar(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);
    await expect(page.getByTestId('tour-spotlight')).toBeVisible();

    // Panel and content animations collapse to the 100ms opacity-only fallback
    const animationDuration = await popover.evaluate((el) => getComputedStyle(el).animationDuration);
    expect(parseFloat(animationDuration)).toBeLessThanOrEqual(0.15);

    // Spotlight pulse is disabled under reduced motion
    const pulse = await page
      .getByTestId('tour-spotlight')
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(pulse).not.toBe('tour-spotlight-pulse');
  });

  test('completion screen restarts the tour from Chapter 1', async ({ page }) => {
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);

    // Jump to the final chapter and step to the completion card. Wait for each
    // step to settle so a click cannot land during a route transition.
    await page.getByTestId('tour-chapter-button').click();
    await page.getByTestId('tour-chapter-overview').getByTestId('tour-chapter-item').nth(6).click();
    for (let i = 0; i < 4; i += 1) {
      const counter = page.getByTestId('tour-step-counter');
      const before = await counter.textContent();
      await page.getByRole('button', { name: /^next$/i }).click();
      await expect
        .poll(async () => {
          if (await page.getByTestId('tour-completion-card').isVisible().catch(() => false)) {
            return 'complete';
          }
          return (await counter.textContent().catch(() => null)) ?? 'gone';
        })
        .not.toBe(before);
      await settleTourPanel(page);
    }
    const completion = page.getByTestId('tour-completion-card');
    await expect(completion).toBeVisible();
    await expect(completion).toContainText('Step 26 of 26');
    await page.screenshot({ path: 'test-results/tour-completion.png' });

    await completion.getByRole('button', { name: /restart tour/i }).click();
    await expect(page.getByTestId('tour-popover')).toBeVisible();
    await expect(page.getByTestId('tour-announcer')).toContainText('Step 1 of 26');
  });

  test('an in-progress tour resumes from its checkpoint after reload', async ({ page }) => {
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('tour-announcer')).toContainText('Step 3 of 26');

    await page.reload();
    const resumed = page.getByTestId('tour-popover');
    await expect(resumed).toBeVisible();
    await expect(resumed).toContainText('Step 3 of 26');
    await expect(resumed).toContainText('Chapter 1 of 7');
  });

  test('a completed v3 tour is offered its new v4 chapters once, without a full replay gate', async ({ page }) => {
    await setupTourMockApi(page);
    await seedCompletedOnboarding(page, 3);

    await page.goto('/app/overview');
    // No welcome modal (already completed); the version upgrade auto-opens the
    // tour directly at the first newly introduced step.
    await expect(page.getByTestId('welcome-modal')).toBeHidden();
    const popover = page.getByTestId('tour-popover');
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('Step 1 of 26');
    await expect(page.getByTestId('tour-new-badge')).toBeVisible();
    await page.screenshot({ path: 'test-results/tour-version-upgrade.png' });

    // Dismissing marks the record seen at the new version: no auto-relaunch
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
    await page.reload();
    await expect(page.getByTestId('welcome-modal')).toBeHidden();
    await expect(page.getByTestId('tour-popover')).toBeHidden();
  });

  test('mobile: chapter segments and navigator fit the bottom sheet without overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);

    await expect(page.getByTestId('tour-chapter-segment')).toHaveCount(7);
    await page.getByTestId('tour-chapter-button').click();
    const overview = page.getByTestId('tour-chapter-overview');
    await expect(overview).toBeVisible();
    const box = await popover.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflows).toBe(false);
    await page.screenshot({ path: 'test-results/tour-chapter-mobile.png' });
  });

  test('welcome modal previews the seven-chapter path', async ({ page }) => {
    await setupTourMockApi(page);
    await page.goto('/app/overview');

    const welcome = page.getByTestId('welcome-modal');
    await expect(welcome).toBeVisible();
    await expect(welcome).toContainText('Interactive Field Tour');
    await expect(welcome).toContainText('~6 min');

    const path = welcome.getByTestId('welcome-chapter-path');
    await expect(path).toBeVisible();
    await expect(path.locator('li')).toHaveCount(7);
    const titles = [
      'Welcome to Hopper',
      'Dashboard & Workspace',
      'Repositories & GitHub',
      'Failure Intelligence',
      'Diagnosis & Developer Workflow',
      'Feedback & Support',
      'Personalization & Productivity',
    ];
    for (let i = 0; i < titles.length; i += 1) {
      await expect(path.locator('li').nth(i)).toContainText(titles[i]);
    }
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflows).toBe(false);
  });

  test('tour footer stacks primary navigation and chapter sheet keeps readable rows', async ({ page }) => {
    await setupTourMockApi(page);
    const popover = await launchTourFromWelcome(page);
    await settleTourPanel(page);

    const previous = popover.getByRole('button', { name: /^previous$/i });
    const next = popover.getByRole('button', { name: /^next$/i });
    const exit = popover.getByRole('button', { name: /^exit$/i });
    const chapters = page.getByTestId('tour-chapter-button');
    const skip = page.getByTestId('tour-skip-chapter');
    const popoverBox = await popover.boundingBox();
    expect(popoverBox).not.toBeNull();
    if (!popoverBox) return;

    for (const control of [previous, next, exit, chapters, skip]) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(popoverBox.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(popoverBox.x + popoverBox.width + 1);
        expect(box.y).toBeGreaterThanOrEqual(popoverBox.y - 1);
        expect(box.y + box.height).toBeLessThanOrEqual(popoverBox.y + popoverBox.height + 1);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      }
    }

    const prevBox = await previous.boundingBox();
    const nextBox = await next.boundingBox();
    const exitBox = await exit.boundingBox();
    expect(prevBox).not.toBeNull();
    expect(nextBox).not.toBeNull();
    expect(exitBox).not.toBeNull();
    if (prevBox && nextBox && exitBox) {
      expect(Math.abs(prevBox.y - nextBox.y)).toBeLessThan(4);
      expect(exitBox.y + exitBox.height).toBeLessThanOrEqual(prevBox.y + 1);
      expect(prevBox.width + nextBox.width).toBeGreaterThanOrEqual(popoverBox.width - 60);
    }

    await chapters.click();
    const overview = page.getByTestId('tour-chapter-overview');
    await expect(overview).toBeVisible();
    await expect(overview.getByTestId('tour-chapter-item')).toHaveCount(7);
    await expect(overview.getByTestId('tour-chapter-list')).toHaveCSS('overflow-y', 'auto');
    await expect(overview.getByTestId('tour-chapter-item').first().locator('.truncate')).toHaveCount(0);

    const listBox = await overview.getByTestId('tour-chapter-list').boundingBox();
    expect(listBox).not.toBeNull();
    if (listBox) {
      expect(listBox.y + listBox.height).toBeLessThanOrEqual(popoverBox.y + popoverBox.height + 1);
    }

    await page.keyboard.press('Escape');
    await expect(overview).toBeHidden();
    await expect(chapters).toBeFocused();
  });
});
