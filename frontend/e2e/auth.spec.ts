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

test.describe('authentication experience', () => {
  test('login renders its entrance and the GitHub action is available', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
    const cta = page.getByRole('button', { name: /continue with github/i });
    await expect(cta).toBeVisible();
    await expect(cta).toBeEnabled();
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'idle');

    // Entrance settles to fully visible content.
    await expect
      .poll(() => page.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el).opacity))
      .toBe('1');
  });

  test('OAuth error shows an alert and the button stays retryable', async ({ page }) => {
    await page.goto('/login?error=access_denied');
    // Scope to our notice; Next renders its own route-announcer role="alert".
    const alert = page.locator('main p[role="alert"]');
    await expect(alert).toContainText(/authorization was cancelled/i);
    await expect(page.getByRole('button', { name: /continue with github/i })).toBeEnabled();
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'error');
  });

  test('authorization exchange shows a busy state, then restores the button on failure', async ({
    page,
  }) => {
    // Hold the code exchange: this is the one auth phase with real duration.
    await page.unroute('**/api/**');
    await page.route('**/api/auth/github/callback**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: { message: 'exchange failed' } }),
      });
    });

    await page.goto('/login?code=test-code&state=test-state');

    const button = page.getByRole('button', { name: /finishing sign-in/i });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'exchanging');

    // Failure lands in the alert and the action becomes retryable again.
    await expect(page.locator('main p[role="alert"]')).toContainText(/exchange failed/i);
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'error');
    const retry = page.getByRole('button', { name: /continue with github/i });
    await expect(retry).toBeEnabled();
    await expect(retry).toHaveAttribute('aria-busy', 'false');
  });

  test('signup shares the screen and switches mode without a hard reload', async ({ page }) => {
    await page.goto('/signup');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your Hopper account.' })
    ).toBeVisible();

    await page.getByRole('link', { name: /already have an account/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
  });

  test('a URL-supplied token is ignored and never persisted', async ({ page }) => {
    await page.goto('/login?token=forged-session-token');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();
    await expect(page.locator('[data-auth-state]')).toHaveAttribute('data-auth-state', 'idle');

    // The legacy /auth gateway must not accept the same handoff either.
    await page.goto('/auth?token=forged-session-token');
    await expect(page.getByRole('heading', { name: /welcome to hopper/i })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();
  });

  test('a legacy localStorage token is purged and ignored when the server session is anonymous', async ({
    page,
  }) => {
    await page.unroute('**/api/**');
    await page.route('**/api/**', (route) => {
      if (new URL(route.request().url()).pathname === '/api/auth/session') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, authenticated: false, user: null, profile: null, workspaces: [] }),
        });
      }
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'stubbed' } }),
      });
    });

    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'forged', login: 'forged', exp: Math.floor(Date.now() / 1000) + 3600 })
    ).toString('base64url');
    const forged = `${header}.${payload}.sig`;

    await page.addInitScript((token) => {
      window.localStorage.setItem('hopper_auth_token', token);
    }, forged);

    await page.goto('/app/overview');
    await expect(page).toHaveURL(/\/(login|signup)/);
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();
  });

  test('reduced motion keeps the authentication content visible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Hopper.' })).toBeVisible();
    await expect(page.getByRole('button', { name: /continue with github/i })).toBeVisible();
  });

  test('OAuth 409 identity conflict shows recovery guidance and stays retryable', async ({ page }) => {
    await page.unroute('**/api/**');
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, authenticated: false, user: null, profile: null, workspaces: [] }),
      })
    );
    await page.route('**/api/auth/github/callback**', (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: { code: 'ACCOUNT_IDENTITY_CONFLICT', message: 'GitHub identity conflict' },
          requestId: 'req-oauth-409',
        }),
      })
    );

    await page.goto('/login?code=conflict-code&state=test-state');
    await expect(page.locator('main p[role="alert"]')).toContainText(
      /already linked to a different Hopper account/i
    );
    await expect(page.getByRole('button', { name: /continue with github/i })).toBeEnabled();
  });

  test('logout 503 shows warning with Retry Sign Out action and clears after retry', async ({ page }) => {
    await page.unroute('**/api/**');
    let logoutStatus = 503;
    let logoutAttempted = false;
    const userId = '00000000-0000-4000-8000-000000000001';
    const profileId = '11111111-1111-4111-8111-111111111111';
    const workspaceId = '33333333-3333-4333-8333-333333333333';
    const profile = {
      id: profileId,
      user_id: userId,
      username: 'octocat',
      full_name: 'Octo Cat',
      current_workspace_id: workspaceId,
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const workspace = { id: workspaceId, name: 'Core Platform', type: 'organization', is_public: false };

    await page.route('**/api/**', (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      const method = request.method();
      const json = (body: unknown, status = 200) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

      if (pathname === '/api/auth/session') {
        if (logoutAttempted) {
          return json({
            success: true,
            authenticated: false,
            user: null,
            profile: null,
            workspaces: [],
          });
        }
        return json({
          success: true,
          authenticated: true,
          user: { id: userId, login: 'octocat', email: 'engineer@example.com' },
          profile,
          currentWorkspaceId: workspaceId,
          currentWorkspace: workspace,
          workspaces: [workspace],
        });
      }
      if (pathname === '/api/auth/logout' && method === 'POST') {
        logoutAttempted = true;
        return logoutStatus === 503
          ? json(
              {
                success: false,
                error: { code: 'SESSION_REVOCATION_UNAVAILABLE', message: 'Revocation service down' },
                requestId: 'req-logout-503',
              },
              503
            )
          : json({ success: true });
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
      if (pathname === '/api/workspaces') return json({ success: true, count: 1, workspaces: [workspace] });
      if (pathname === '/api/user/profile') return json({ success: true, profile });
      if (pathname === `/api/workspaces/${workspaceId}/members`) {
        return json({
          success: true,
          count: 1,
          members: [{ id: 'm1', workspace_id: workspaceId, user_id: profileId, role: 'owner' }],
        });
      }
      if (pathname === '/api/auth/sync-status') {
        return json({
          success: true,
          sync: {
            workspaceId,
            status: 'completed',
            organizationsSynced: 1,
            repositoriesSynced: 0,
            lastError: null,
            updatedAt: '2026-12-15T00:00:00.000Z',
          },
        });
      }
      if (pathname === '/api/repositories') return json({ success: true, count: 0, repositories: [] });
      if (pathname === '/api/diagnose/history') return json({ success: true, count: 0, diagnoses: [] });
      if (pathname === '/api/notifications') return json({ success: true, notifications: [], unreadCount: 0 });
      if (pathname === '/api/feedback/capabilities') {
        return json({
          success: true,
          capabilities: { isFeedbackAdmin: false, isSecurityReviewer: false, securityStorageConfigured: true },
        });
      }
      if (pathname === '/api/health') return json({ status: 'healthy', dependencies: {} });
      return json({ success: true });
    });

    await page.addInitScript((wsId) => {
      window.localStorage.setItem(
        `hopper_onboarding_state_v1:${wsId}`,
        JSON.stringify({ tourVersion: 1, status: 'completed', dismissedGuides: [] })
      );
      window.localStorage.setItem('hopper_onboarding_welcome_dismissed', 'true');
    }, workspaceId);

    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await page.locator('[data-tour="user-menu"] button').first().click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Finish signing out')).toBeVisible();
    const retry = page.getByRole('button', { name: /retry sign out/i });
    await expect(retry).toBeVisible();

    logoutStatus = 200;
    await retry.click();
    await expect(page.getByText('Finish signing out')).toBeHidden();
  });
});
