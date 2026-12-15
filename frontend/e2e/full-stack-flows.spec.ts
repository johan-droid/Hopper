import { expect, test, type Page } from '@playwright/test';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const PROFILE_ID = '11111111-1111-4111-8111-111111111111';
const MEMBER_PROFILE_ID = '22222222-2222-4222-8222-222222222222';
const WS_ID = '33333333-3333-4333-8333-333333333333';
const ORG_ID = '44444444-4444-4444-8444-444444444444';
const FAILURE_ID = '55555555-5555-4555-8555-555555555555';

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
    email: 'grace@hopper.dev',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    phone: '',
    confirmed_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-01-01T00:00:00.000Z',
    app_metadata: { provider: 'github', providers: ['github'] },
    user_metadata: {},
    identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
};

async function seedApiEnvironment(page: Page) {
  let profile = {
    id: PROFILE_ID,
    user_id: USER_ID,
    username: 'gracehopper',
    full_name: 'Grace Hopper',
    avatar_url: null,
    bio: 'Compiler engineer',
    current_workspace_id: WS_ID,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
  };

  let workspaces = [
    {
      id: WS_ID,
      name: 'Core Platform',
      type: 'organization',
      owner_id: PROFILE_ID,
      description: 'Production CI intelligence',
      is_public: false,
      created_at: '2026-11-01T00:00:00.000Z',
      updated_at: '2026-11-01T00:00:00.000Z',
    },
  ];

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
      user_id: MEMBER_PROFILE_ID,
      role: 'developer',
      username: 'teammate',
      full_name: 'Alan Turing',
      created_at: '2026-11-02T00:00:00.000Z',
    },
  ];

  await page.addInitScript(
    ({ wsId }) => {
      // Mark tour completed so modal overlay does not block interactive tests
      window.localStorage.setItem(
        `hopper_onboarding_state_v1:${wsId}`,
        JSON.stringify({
          tourVersion: 1,
          status: 'completed',
          dismissedGuides: [],
        })
      );
    },
    { wsId: WS_ID }
  );

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    if (pathname === '/api/health') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'healthy',
          service: 'Hopper API',
          version: '1.0.0',
          environment: 'test',
          dependencies: {
            database: { status: 'healthy', isHealthy: true, latencyMs: 3, hasPgvector: true },
            coordination: { status: 'healthy', isHealthy: true, backend: 'postgres' },
            queue: { status: 'healthy', isHealthy: true, backend: 'postgres', pending: 2 },
          },
        }),
      });
    }

    if (pathname === '/api/onboarding') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          records: [
            {
              guidance_id: 'welcome.v1',
              guidance_version: 1,
              lifecycle_status: 'completed',
            },
            {
              guidance_id: 'workspace-tour.v1',
              guidance_version: 1,
              lifecycle_status: 'completed',
            },
          ],
        }),
      });
    }

    if (pathname === '/api/auth/me' || pathname === '/api/auth/session') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          authenticated: true,
          user: { id: USER_ID, login: 'gracehopper', email: SESSION.user.email },
          profile,
          currentWorkspaceId: WS_ID,
          currentWorkspace: workspaces[0],
          workspaces,
        }),
      });
    }

    if (pathname === '/api/user/profile' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, profile }),
      });
    }

    if (pathname === '/api/user/profile' && method === 'PUT') {
      const body = req.postDataJSON();
      profile = {
        ...profile,
        username: body.username ?? profile.username,
        full_name: body.fullName ?? profile.full_name,
        bio: body.bio ?? profile.bio,
      };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, profile }),
      });
    }

    if (pathname === '/api/user/profile/workspace' && method === 'PATCH') {
      const body = req.postDataJSON();
      profile = { ...profile, current_workspace_id: body.workspaceId };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, profile }),
      });
    }

    if (pathname === '/api/workspaces' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: workspaces.length, workspaces }),
      });
    }

    if (pathname === '/api/workspaces' && method === 'POST') {
      const body = req.postDataJSON();
      const created = {
        id: '66666666-6666-4666-8666-666666666666',
        name: body.name,
        type: body.type ?? 'organization',
        owner_id: PROFILE_ID,
        description: body.description ?? null,
        is_public: false,
        created_at: '2026-12-15T00:00:00.000Z',
        updated_at: '2026-12-15T00:00:00.000Z',
      };
      workspaces = [created, ...workspaces];
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, workspace: created }),
      });
    }

    if (pathname === `/api/workspaces/${WS_ID}` && method === 'PATCH') {
      const body = req.postDataJSON();
      workspaces = workspaces.map((ws) =>
        ws.id === WS_ID ? { ...ws, ...body } : ws
      );
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, workspace: workspaces[0] }),
      });
    }

    if (pathname === `/api/workspaces/${WS_ID}/members` && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: members.length, members }),
      });
    }

    if (pathname === `/api/workspaces/${WS_ID}/members/${MEMBER_PROFILE_ID}` && method === 'PATCH') {
      const body = req.postDataJSON();
      members = members.map((m) =>
        m.user_id === MEMBER_PROFILE_ID ? { ...m, role: body.role } : m
      );
      const updated = members.find((m) => m.user_id === MEMBER_PROFILE_ID);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, member: updated }),
      });
    }

    if (pathname === `/api/workspaces/${WS_ID}/members/${MEMBER_PROFILE_ID}` && method === 'DELETE') {
      members = members.filter((m) => m.user_id !== MEMBER_PROFILE_ID);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, message: 'Removed' }),
      });
    }

    if (pathname === '/api/organizations') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          count: 1,
          organizations: [
            {
              id: ORG_ID,
              workspace_id: WS_ID,
              github_installation_id: 909090,
              slug: 'acme-eng',
              login: 'acme-eng',
              account_type: 'Organization',
              plan: 'free',
              monthly_run_limit: 30,
              runs_used_this_period: 12,
              installation_status: 'active',
              auto_retry_policy: false,
              has_slack_webhook: true,
              has_discord_webhook: false,
            },
          ],
        }),
      });
    }

    if (pathname === '/api/billing/checkout' && method === 'POST') {
      const body = req.postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          plan: body.plan,
          url: '/app/settings/billing?success=true',
          message: `Checkout acknowledged for ${body.plan}.`,
        }),
      });
    }

    if (pathname === '/api/telemetry/overview') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaceId: WS_ID,
          generatedAt: '2026-12-15T00:00:00.000Z',
          queue: { pending: 2, processing: 1, completed: 19, failed: 0, dead: 0, deadLetters: 0 },
          aiGateway: {
            windowDays: 7,
            totalRequests: 19,
            successCount: 19,
            failedCount: 0,
            avgLatencyMs: 280,
            promptTokens: 8400,
            completionTokens: 2100,
            circuitBreakers: [{ providerId: 'groq', state: 'closed', consecutiveFailures: 0 }],
          },
          pipeline: { repositories: 2, activeRepositories: 2, failures7d: 19, diagnoses7d: 19 },
          recentEvents: [],
        }),
      });
    }

    if (pathname === '/api/telemetry/audit-logs') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaceId: WS_ID,
          logs: [
            {
              id: 'aud-1',
              action: 'workspace.created',
              resourceType: 'workspace',
              resourceId: WS_ID,
              metadata: {},
              actorUsername: 'gracehopper',
              createdAt: '2026-12-15T00:00:00.000Z',
            },
          ],
          pagination: { total: 1, limit: 15, offset: 0 },
        }),
      });
    }

    if (pathname === `/api/failures/${FAILURE_ID}`) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          failure: {
            id: FAILURE_ID,
            repositoryId: 'repo-1',
            repoFullName: 'acme-eng/core-api',
            workflowName: 'CI Suite',
            jobName: 'integration-tests',
            failedStepName: 'Run Vitest',
            branch: 'main',
            commitSha: 'c0ffee1122334455667788990011223344556677',
            prNumber: 77,
            actorLogin: 'gracehopper',
            githubRunId: 5001,
            githubJobId: 6001,
            githubRunAttempt: 1,
            durationMs: 42000,
            exitCode: 1,
            failedAt: '2026-12-15T00:00:00.000Z',
            sanitizedLogSnippet: '1: FAIL auth.spec.ts\n2: AssertionError: expected 200 got 401',
            signatureId: 'sig-1',
            signatureHash: 'sha256:abc123def456',
            errorCategory: 'test_assertion',
            flakinessScore: 25,
          },
          report: {
            id: 'rep-1',
            failureId: FAILURE_ID,
            rootCauseClues: 'Token expiry check failed under clock drift.',
            likelyFlakyTest: 'auth.spec.ts',
            flakyConfidence: 25,
            relevantLogLines: [
              { line_number: 2, content: 'AssertionError: expected 200 got 401', explanation: 'Status mismatch' },
            ],
            suggestedNextCheck: 'Inspect JWT leeway configuration.',
            llmModelUsed: 'groq/llama-3.3-70b-versatile',
            promptTokens: 320,
            completionTokens: 90,
            createdAt: '2026-12-15T00:00:00.000Z',
          },
        }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, count: 0, repositories: [], diagnoses: [] }),
    });
  });
}

test.describe('Full-stack integrated user flows', () => {
  test.beforeEach(async ({ page }) => {
    await seedApiEnvironment(page);
  });

  test('renders single failure detail page with verified log and AI diagnosis', async ({ page }) => {
    await page.goto(`/app/failures/${FAILURE_ID}`);
    await expect(page.getByRole('heading', { name: /CI Suite/i })).toBeVisible();
    await expect(page.getByText('Token expiry check failed under clock drift.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Open signature investigation/i })).toBeVisible();
  });

  test('edits user profile and workspace settings on Settings page', async ({ page }) => {
    await page.goto('/app/settings/general');
    const fullNameInput = page.getByLabel('Full name');
    await expect(fullNameInput).toHaveValue('Grace Hopper');
    await fullNameInput.fill('Rear Admiral Grace Hopper');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Profile saved to database.')).toBeVisible();

    const wsNameInput = page.getByLabel(/Workspace name/i);
    await expect(wsNameInput).toHaveValue('Core Platform');
    await wsNameInput.fill('Core Platform v2');
    await page.getByRole('button', { name: 'Save workspace' }).click();
    await expect(page.getByText('Workspace settings updated.')).toBeVisible();
  });

  test('displays live organization quota and inactive subscription notice', async ({ page }) => {
    await page.goto('/app/settings/billing');
    await expect(page.getByText('@acme-eng')).toBeVisible();
    await expect(page.getByText('12 / 30 (40%)')).toBeVisible();
    await expect(page.getByText('Subscriptions are currently inactive')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Subscriptions Inactive' }).first()).toBeDisabled();
  });

  test('updates member role and confirms member removal in native dialog', async ({ page }) => {
    await page.goto('/app/settings/members');
    const roleSelect = page.getByLabel('Role for Alan Turing');
    await roleSelect.selectOption('admin');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Updated teammate to admin/i)).toBeVisible();

    await page.getByRole('button', { name: 'Remove Alan Turing' }).click();
    const nativeDialog = page.getByRole('dialog');
    await expect(page.getByRole('heading', { name: 'Remove workspace member?' })).toBeVisible();
    await expect(nativeDialog).toBeVisible();
    // Native dialog uses the shared modal motion token and locks page scroll.
    await expect
      .poll(() => nativeDialog.evaluate((el) => getComputedStyle(el).animationName))
      .toContain('native-dialog-enter');
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.overflow))
      .toBe('hidden');
    await page.getByRole('button', { name: 'Remove member' }).click();
    await expect(page.getByText(/Removed teammate from workspace/i)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.overflow))
      .not.toBe('hidden');
  });

  test('renders workspace telemetry on Integrations and audit logs on Security page', async ({ page }) => {
    await page.goto('/app/integrations');
    await expect(page.getByText(/7d requests: 19/i)).toBeVisible();
    await expect(page.getByText(/1 linked GitHub organization synced/i)).toBeVisible();

    await page.goto('/app/settings/security');
    await expect(page.getByText('workspace.created')).toBeVisible();
  });
});
