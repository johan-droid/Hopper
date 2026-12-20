import { expect, test, type Page } from '@playwright/test';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const PROFILE_ID = '11111111-1111-4111-8111-111111111111';
const WORKSPACE_ID = '33333333-3333-4333-8333-333333333333';

const PROFILE = {
  id: PROFILE_ID,
  user_id: USER_ID,
  username: 'octocat',
  full_name: 'Octo Cat',
  avatar_url: null,
  bio: null,
  current_workspace_id: WORKSPACE_ID,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const WORKSPACE = {
  id: WORKSPACE_ID,
  name: 'Core Platform',
  type: 'organization',
  owner_id: PROFILE_ID,
  description: null,
  is_public: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const seedSession = async (page: Page) => {
  await page.addInitScript((wsId) => {
    // Mark onboarding complete so overlay modals do not block shell interactions.
    window.localStorage.setItem(
      `hopper_onboarding_state_v1:${wsId}`,
      JSON.stringify({ tourVersion: 1, status: 'completed', dismissedGuides: [] })
    );
  }, WORKSPACE_ID);

  // Keep the suite fast and deterministic: no request leaves the browser.
  // Authentication is proven through the same `/api/auth/session` endpoint the
  // browser uses with its HttpOnly cookie; no localStorage token is seeded.
  await page.route('**/api/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (pathname === '/api/auth/session' || pathname === '/api/auth/me') {
      return json({
        success: true,
        authenticated: true,
        user: { id: USER_ID, login: 'octocat', email: 'engineer@example.com' },
        profile: PROFILE,
        currentWorkspaceId: WORKSPACE_ID,
        currentWorkspace: WORKSPACE,
        workspaces: [WORKSPACE],
      });
    }
    if (pathname === '/api/onboarding') {
      return json({
        success: true,
        records: [
          { guidance_id: 'welcome.v1', guidance_version: 1, lifecycle_status: 'completed' },
          { guidance_id: 'workspace-tour.v1', guidance_version: 4, lifecycle_status: 'completed' },
        ],
      });
    }
    if (pathname === '/api/workspaces') {
      return json({ success: true, count: 1, workspaces: [WORKSPACE] });
    }
    if (pathname === '/api/user/profile') {
      return json({ success: true, profile: PROFILE });
    }
    if (pathname === '/api/auth/sync-status') {
      return json({
        success: true,
        sync: {
          workspaceId: WORKSPACE_ID,
          status: 'completed',
          organizationsSynced: 1,
          repositoriesSynced: 0,
          lastError: null,
          startedAt: '2026-12-15T00:00:00.000Z',
          completedAt: '2026-12-15T00:00:02.000Z',
          updatedAt: '2026-12-15T00:00:02.000Z',
        },
      });
    }
    if (pathname === `/api/workspaces/${WORKSPACE_ID}/members`) {
      return json({
        success: true,
        count: 1,
        members: [
          {
            id: 'mem-1',
            workspace_id: WORKSPACE_ID,
            user_id: PROFILE_ID,
            role: 'owner',
            username: 'octocat',
            full_name: 'Octo Cat',
          },
        ],
      });
    }
    if (pathname === '/api/repositories') {
      return json({ success: true, count: 0, repositories: [] });
    }
    if (pathname === '/api/diagnose/history') {
      return json({ success: true, count: 0, diagnoses: [] });
    }
    if (pathname === '/api/notifications') {
      return json({ success: true, notifications: [], unreadCount: 0 });
    }
    if (pathname === '/api/feedback/capabilities') {
      return json({
        success: true,
        capabilities: { isFeedbackAdmin: false, isSecurityReviewer: false, securityStorageConfigured: true },
      });
    }
    if (pathname === '/api/organizations') {
      return json({ success: true, count: 0, organizations: [] });
    }
    if (pathname === '/api/health') {
      return json({
        status: 'healthy',
        service: 'Hopper API',
        version: '1.0.0',
        dependencies: {
          database: { isHealthy: true, latencyMs: 2 },
          coordination: { isHealthy: true, backend: 'postgres' },
          queue: { isHealthy: true, backend: 'postgres' },
        },
      });
    }
    return json({ success: true }, 200);
  });
};

test.describe('authenticated shell', () => {
  test.beforeEach(async ({ page }) => {
    await seedSession(page);
  });

  test('renders both navigation groups and the workspace chrome', async ({ page }) => {
    await page.goto('/app/overview');

    // Below md the sidebar is an off-canvas drawer and is inert until opened.
    // A click can land before hydration under parallel load, so retry until the
    // drawer actually mounts. Only click when the toggle is actually visible:
    // on desktop it exists but is hidden, and clicking it would just wait for
    // actionability until the retry budget ran out.
    const openNav = page.getByRole('button', { name: /open navigation/i });
    const nav = page.getByRole('navigation', { name: /primary/i });
    await expect(async () => {
      if (await openNav.isVisible()) await openNav.click();
      await expect(nav).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(nav.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Repositories' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Diagnosis History' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible();
    await expect(nav.getByRole('link', { name: /billing/i })).toHaveCount(0);

    await expect(page.getByRole('main')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();
  });

  test('deep link stays on the requested path across a reload', async ({ page }) => {
    await page.goto('/app/diagnoses');
    await expect(page).toHaveURL(/\/app\/diagnoses$/);

    await page.reload();
    await expect(page).toHaveURL(/\/app\/diagnoses$/);
    await expect(page.getByRole('main')).toBeVisible();
  });

  test('command palette navigates between routes', async ({ page }) => {
    await page.goto('/app/overview');

    await page.getByRole('button', { name: /open command palette/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await page.keyboard.type('security');
    await dialog.getByRole('option', { name: /security/i }).first().click();
    await expect(page).toHaveURL(/\/app\/settings\/security$/);
  });

  test('settings redirects to the general tab and tab links update the URL', async ({ page }) => {
    await page.goto('/app/settings');
    await expect(page).toHaveURL(/\/app\/settings\/general$/);

    const tabs = page.getByRole('navigation', { name: /settings sections/i });
    await tabs.getByRole('link', { name: 'Members' }).click();
    await expect(page).toHaveURL(/\/app\/settings\/members$/);
    await expect(tabs.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page');
  });

  test('an invalid failure id is rejected without a request', async ({ page }) => {
    await page.goto('/app/failures/not%20a%20valid%20id');
    await expect(page.getByRole('heading', { name: /invalid failure id/i })).toBeVisible();
  });

  test('groups navigation, shows workspace role and sync health, and opens mobile drawer with Quick Start', async ({
    page,
  }) => {
    await page.goto('/app/overview');
    const nav = page.getByRole('navigation', { name: /primary/i });
    const openNav = page.getByRole('button', { name: /open navigation/i });
    await expect(async () => {
      if (await openNav.isVisible()) await openNav.click();
      await expect(nav).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });

    await expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Investigations' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Repositories' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Reliability' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Integrations' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible();
    await expect(page.getByTestId('workspace-role')).toContainText('owner');
    await expect(page.getByTestId('workspace-sync-status')).toContainText('GitHub synced');
    await expect(page.getByTestId('quick-start-strip')).toBeVisible();

    if (await page.getByRole('button', { name: /close navigation/i }).isVisible()) {
      await page.getByRole('button', { name: /close navigation/i }).click();
      await expect(page.getByRole('button', { name: /close navigation/i })).toBeHidden();
    }
  });
});
