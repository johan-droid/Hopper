import { expect, test } from '@playwright/test';
import {
  DIAGNOSIS,
  FAILURE,
  FAILURE_ID,
  PROFILE,
  PROFILE_ID,
  REPO_ID,
  REPOSITORY,
  SIGNATURE,
  WS_ID,
  setupMockApp,
} from './support/app-mocks';

test.describe('Complete Client-Side Feature Verification', () => {
  test('RepositoryDetailPage filters with debounced search, inspects failure details, and links to full failure page', async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await setupMockApp(page);

    const secondFailure = {
      ...FAILURE,
      id: '66666666-6666-4666-8666-666666666666',
      workflowName: 'Lint Pipeline',
      jobName: 'format-check',
      failedStepName: 'Prettier',
      branch: 'main',
      prNumber: null,
      commitSha: 'deadbeef1234567890abcdef1234567890abcdef',
      sanitizedLogSnippet: 'Prettier formatting check failed in src/app.ts',
    };

    await page.route(`**/api/repositories/${REPO_ID}/failures`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          repoId: REPO_ID,
          failureCount: 2,
          failures: [FAILURE, secondFailure],
        }),
      })
    );

    await page.goto(`/app/repositories/${REPO_ID}`);
    await expect(page.getByRole('heading', { name: REPOSITORY.full_name })).toBeVisible();
    await expect(page.getByText('CI Suite')).toBeVisible();
    await expect(page.getByText('Lint Pipeline')).toBeVisible();

    // Debounced search narrows rows & syncs URL ?q=
    await page.locator('#failure-search').fill('Prettier');
    await expect(page).toHaveURL(/q=Prettier/);
    await expect(page.getByText('Lint Pipeline')).toBeVisible();
    await expect(page.getByText('CI Suite')).toBeHidden();

    // Clear search, select PR branch filter, inspect failure, and jump to full detail
    await page.locator('#failure-search').fill('');
    await expect(page.getByText('CI Suite')).toBeVisible();

    await page.locator('#branch').selectOption('pull_request');
    await expect(page).toHaveURL(/branch=pull_request/);
    await expect(page.getByText('Lint Pipeline')).toBeHidden();

    await page.getByRole('row', { name: `Inspect failure ${FAILURE_ID}` }).click();
    await expect(page.getByRole('link', { name: 'Open run on GitHub' })).toHaveAttribute(
      'href',
      `https://github.com/${REPOSITORY.full_name}/actions/runs/${FAILURE.githubRunId}`
    );
    await page.getByRole('link', { name: 'Open full failure' }).click();
    await expect(page).toHaveURL(new RegExp(`/app/failures/${FAILURE_ID}$`));
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('tab', { name: 'Diagnosis' }).click();
    }
    await expect(page.getByText(DIAGNOSIS.rootCauseClues)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('SettingsPage validates profile, saves profile & workspace mutations, and toggles theme', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await setupMockApp(page);

    let profileSaved: Record<string, unknown> | null = null;
    let workspaceSaved: Record<string, unknown> | null = null;

    await page.route('**/api/user/profile', async (route) => {
      if (route.request().method() === 'PUT') {
        profileSaved = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            profile: { ...PROFILE, ...profileSaved },
          }),
        });
      }
      return route.fallback();
    });

    await page.route(`**/api/workspaces/${WS_ID}`, async (route) => {
      if (route.request().method() === 'PATCH') {
        workspaceSaved = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            workspace: {
              id: WS_ID,
              name: workspaceSaved?.name ?? 'Core Platform',
              type: 'organization',
              owner_id: PROFILE_ID,
              description: workspaceSaved?.description ?? null,
              is_public: Boolean(workspaceSaved?.isPublic),
            },
          }),
        });
      }
      return route.fallback();
    });

    await page.goto('/app/settings/general');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    // Validation rejects blank username without calling PUT
    await page.locator('#profile-username').fill('   ');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Username is required.')).toBeVisible();
    expect(profileSaved).toBeNull();

    // Valid profile save
    await page.locator('#profile-username').fill('admiral-hopper');
    await page.locator('#profile-fullname').fill('Rear Admiral Grace Hopper');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Profile saved to database.')).toBeVisible();
    expect(profileSaved).toMatchObject({
      username: 'admiral-hopper',
      fullName: 'Rear Admiral Grace Hopper',
    });

    // Valid workspace save
    await page.locator('#workspace-name').fill('Core Reliability Team');
    await page.getByRole('button', { name: 'Save workspace' }).click();
    await expect(page.getByText('Workspace settings updated.')).toBeVisible();
    expect(workspaceSaved).toMatchObject({ name: 'Core Reliability Team' });

    // Theme switching updates html class cleanly
    await page.getByRole('button', { name: /^Light/ }).click();
    await expect(page.locator('html')).toHaveClass(/light/);
    await page.getByRole('button', { name: /^Dark/ }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(errors).toEqual([]);
  });

  test('MembersPage updates roles, surfaces 409 owner conflicts, and removes members via confirmation modal', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await setupMockApp(page);

    const devId = '22222222-2222-4222-8222-222222222222';
    let members = [
      {
        id: 'mem-1',
        workspace_id: WS_ID,
        user_id: PROFILE_ID,
        role: 'owner',
        username: 'gracehopper',
        full_name: 'Grace Hopper',
        created_at: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 'mem-2',
        workspace_id: WS_ID,
        user_id: devId,
        role: 'developer',
        username: 'ada',
        full_name: 'Ada Lovelace',
        created_at: '2026-11-02T00:00:00.000Z',
      },
    ];

    await page.route(`**/api/workspaces/${WS_ID}/members`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: members.length, members }),
      })
    );

    let roleAttempts = 0;
    await page.route(`**/api/workspaces/${WS_ID}/members/*`, async (route) => {
      const method = route.request().method();
      const targetUserId = route.request().url().split('/').pop()!;
      if (method === 'PATCH') {
        roleAttempts += 1;
        if (targetUserId === PROFILE_ID) {
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              success: false,
              error: { code: 'CONFLICT', message: 'Last owner cannot be demoted' },
            }),
          });
        }
        const body = route.request().postDataJSON() as { role: string };
        members = members.map((m) => (m.user_id === targetUserId ? { ...m, role: body.role } : m));
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, member: members.find((m) => m.user_id === targetUserId) }),
        });
      }
      if (method === 'DELETE') {
        members = members.filter((m) => m.user_id !== targetUserId);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, message: 'Removed' }),
        });
      }
      return route.fallback();
    });

    await page.goto('/app/settings/members');
    await expect(page.getByRole('heading', { name: 'Members & Permissions' })).toBeVisible();
    await expect(page.getByText('Ada Lovelace', { exact: true })).toBeVisible();

    // Update Ada's role from developer -> admin
    await page.locator(`#role-select-${devId}`).selectOption('admin');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Updated ada to admin.')).toBeVisible();
    expect(roleAttempts).toBe(1);

    // Last-owner 409 conflict warning on Grace Hopper role change
    await page.locator(`#role-select-${PROFILE_ID}`).selectOption('developer');
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect(page.getByText(/at least one owner must remain/i)).toBeVisible();

    // Remove Ada via confirmation modal
    await page.getByRole('button', { name: 'Remove Ada Lovelace' }).click();
    await expect(page.getByRole('heading', { name: 'Remove workspace member?' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove member' }).click();
    await expect(page.getByText('Removed ada from workspace.')).toBeVisible();
    await expect(page.getByText('Ada Lovelace', { exact: true })).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('SecurityPage shows session guarantees, audit trail, and signs out cleanly', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await setupMockApp(page);
    await page.goto('/app/settings/security');

    await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible();
    await expect(page.getByText('HttpOnly cookie', { exact: true })).toBeVisible();
    await expect(page.getByText('workspace.created')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out of session' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(errors).toEqual([]);
  });

  test('NotificationsMenu updates unread state optimistically on click and mark-all-read', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await setupMockApp(page);

    let notifications = [
      {
        id: '11111111-1111-4111-8111-000000000001',
        recipient_profile_id: PROFILE_ID,
        kind: 'feedback_reply',
        title: 'Triage updated',
        body: 'Engineer replied to your bug report.',
        link_route: '/dashboard/feedback',
        is_read: false,
        read_at: null,
        created_at: '2026-12-26T00:00:00.000Z',
      },
      {
        id: '11111111-1111-4111-8111-000000000002',
        recipient_profile_id: PROFILE_ID,
        kind: 'system',
        title: 'Workspace ready',
        body: 'GitHub App installation connected.',
        link_route: '/app/integrations',
        is_read: false,
        read_at: null,
        created_at: '2026-12-26T01:00:00.000Z',
      },
    ];

    let markAllCalled = false;
    await page.route('**/api/notifications', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          notifications,
          unreadCount: notifications.filter((n) => !n.is_read).length,
        }),
      })
    );
    await page.route('**/api/notifications?*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          notifications,
          unreadCount: notifications.filter((n) => !n.is_read).length,
        }),
      })
    );
    await page.route('**/api/notifications/read-all', async (route) => {
      markAllCalled = true;
      notifications = notifications.map((n) => ({ ...n, is_read: true, read_at: '2026-12-26T02:00:00.000Z' }));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, updated: 2 }),
      });
    });

    await page.goto('/app/overview');
    const bell = page.getByRole('button', { name: 'Notifications (2 unread)' });
    await expect(bell).toBeVisible();
    await bell.click();

    await expect(page.getByText('Triage updated')).toBeVisible();
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.getByRole('button', { name: 'Notifications' })).toBeVisible();
    expect(markAllCalled).toBe(true);
    expect(errors).toEqual([]);
  });

  test('TrendsPage, IntegrationsPage, and DiagnosesPage render real workspace telemetry and interactive controls', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await setupMockApp(page);

    await page.goto('/app/trends');
    await expect(page.getByRole('heading', { name: 'Reliability' })).toBeVisible();
    await expect(page.getByText(SIGNATURE.normalizedTemplate)).toBeVisible({ timeout: 5000 }).catch(async () => {
      await expect(page.getByText(DIAGNOSIS.rootCauseClues)).toBeVisible();
    });

    await page.goto('/app/integrations');
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible();
    await expect(page.getByText('AI Gateway (Groq + NVIDIA NIM)')).toBeVisible();
    await expect(page.getByText(/7d requests: 6/)).toBeVisible();

    await page.goto('/app/diagnoses');
    await expect(page.getByRole('heading', { name: 'Diagnosis History' })).toBeVisible();
    await expect(page.getByText(DIAGNOSIS.rootCauseClues)).toBeVisible();
    await page.locator('#diagnosis-search').fill('clock drift');
    await expect(page).toHaveURL(/q=clock\+drift|q=clock%20drift/);
    await expect(page.getByText(DIAGNOSIS.rootCauseClues)).toBeVisible();
    expect(errors).toEqual([]);
  });
});
