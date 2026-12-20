import { expect, test, type Page, type Route } from '@playwright/test';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const PROFILE_ID = '11111111-1111-4111-8111-111111111111';
const WS_ID = '33333333-3333-4333-8333-333333333333';
const WS2_ID = '77777777-7777-4777-8777-777777777777';

const BASE_PROFILE = {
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

const WORKSPACE_ONE = {
  id: WS_ID,
  name: 'Core Platform',
  type: 'organization',
  owner_id: PROFILE_ID,
  description: null,
  is_public: false,
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
};

const WORKSPACE_TWO = {
  id: WS2_ID,
  name: 'Platform Infra',
  type: 'organization',
  owner_id: PROFILE_ID,
  description: null,
  is_public: false,
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
};

interface Wave5State {
  denySwitch: boolean;
  profile: typeof BASE_PROFILE;
  repositories: unknown[];
  diagnoses: unknown[];
  syncStatus: string;
  adhocStatuses: number[];
  adhocSuccess: Record<string, unknown>;
  syncEnqueueError: { status: number; code: string; message: string } | null;
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function setupWave5Mock(page: Page, overrides: Partial<Wave5State> = {}) {
  const state: Wave5State = {
    denySwitch: false,
    profile: { ...BASE_PROFILE },
    repositories: [],
    diagnoses: [],
    syncStatus: 'completed',
    adhocStatuses: [],
    syncEnqueueError: null,
    adhocSuccess: {
      signatureHash: 'sha256:fallback-success-001',
      source: 'fallback',
      provider: 'deterministic',
      isFallback: true,
      fallbackReason: 'No AI provider is configured in this test environment.',
      rootCause: 'TypeScript build failed because req.user.login can be undefined.',
      confidence: { level: 'medium', score: 0.7, reasoning: 'Rule engine matched TS2345.' },
      evidence: [
        {
          line_number: 1,
          content: "error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.",
          explanation: 'The compiler rejected the auth route call.',
        },
      ],
      suggestedFix: 'Guard req.user.login before calling createSessionToken.',
      detectedFramework: 'typescript',
      detectedExitCode: 2,
      flakinessScore: 25,
      diagnosis: {
        root_cause_clues: 'TypeScript build failed because req.user.login can be undefined.',
        relevant_log_lines: [
          {
            line_number: 1,
            content: "error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.",
            explanation: 'The compiler rejected the auth route call.',
          },
        ],
        recommended_next_checks: ['Narrow req.user.login before the token call.'],
        suggested_next_check: 'Guard req.user.login before calling createSessionToken.',
        local_repro_command: 'npm run build',
      },
    },
    ...overrides,
  };

  await page.addInitScript(
    ({ wsId }) => {
      window.localStorage.setItem(
        `hopper_onboarding_state_v1:${wsId}`,
        JSON.stringify({ tourVersion: 1, status: 'completed', dismissedGuides: [] })
      );
      window.localStorage.setItem('hopper_onboarding_welcome_dismissed', 'true');
    },
    { wsId: WS_ID }
  );

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();

    if (pathname === '/api/auth/session' || pathname === '/api/auth/me') {
      return json(route, {
        success: true,
        authenticated: true,
        user: { id: USER_ID, login: 'gracehopper', email: 'grace@hopper.dev' },
        profile: state.profile,
        currentWorkspaceId: state.profile.current_workspace_id,
        currentWorkspace:
          state.profile.current_workspace_id === WS2_ID ? WORKSPACE_TWO : WORKSPACE_ONE,
        workspaces: [WORKSPACE_ONE, WORKSPACE_TWO],
      });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      return json(route, { success: true });
    }

    if (pathname === '/api/auth/sync-status' && method === 'GET') {
      return json(route, {
        success: true,
        sync: {
          workspaceId: state.profile.current_workspace_id,
          status: state.syncStatus,
          organizationsSynced: state.repositories.length > 0 ? 1 : 0,
          repositoriesSynced: state.repositories.length,
          lastError: state.syncStatus === 'reauth_required' ? 'GitHub authorization expired.' : null,
          startedAt: '2026-12-15T00:00:00.000Z',
          completedAt: '2026-12-15T00:00:02.000Z',
          updatedAt: '2026-12-15T00:00:02.000Z',
        },
      });
    }

    if (pathname === '/api/auth/sync' && method === 'POST') {
      if (state.syncEnqueueError) {
        const failure = state.syncEnqueueError;
        if (failure.code === 'SYNC_ALREADY_ACTIVE') state.syncStatus = 'syncing';
        return json(
          route,
          {
            success: false,
            error: { code: failure.code, message: failure.message },
            requestId: 'req-sync-409',
          },
          failure.status
        );
      }
      state.syncStatus = 'queued';
      return json(route, { success: true, status: 'queued', jobId: 'job-wave5-1', workspaceId: WS_ID }, 202);
    }

    if (pathname === '/api/onboarding' && method === 'GET') {
      return json(route, {
        success: true,
        records: [
          { guidance_id: 'welcome.v1', guidance_version: 1, lifecycle_status: 'completed' },
          { guidance_id: 'workspace-tour.v1', guidance_version: 4, lifecycle_status: 'completed' },
        ],
      });
    }
    if (pathname === '/api/onboarding' && ['PUT', 'POST'].includes(method)) {
      return json(route, { success: true });
    }

    if (pathname === '/api/workspaces' && method === 'GET') {
      return json(route, { success: true, count: 2, workspaces: [WORKSPACE_ONE, WORKSPACE_TWO] });
    }

    if (pathname.endsWith('/members') && method === 'GET') {
      return json(route, {
        success: true,
        count: 1,
        members: [
          {
            id: 'mem-1',
            workspace_id: state.profile.current_workspace_id,
            user_id: PROFILE_ID,
            role: 'owner',
            username: 'gracehopper',
            full_name: 'Grace Hopper',
            created_at: '2026-11-01T00:00:00.000Z',
          },
        ],
      });
    }

    if (pathname === '/api/user/profile' && method === 'GET') {
      return json(route, { success: true, profile: state.profile });
    }

    if (pathname === '/api/user/profile/workspace' && method === 'PATCH') {
      const body = request.postDataJSON() as { workspaceId?: string };
      if (state.denySwitch) {
        return json(
          route,
          {
            success: false,
            error: { code: 'FORBIDDEN', message: 'Not a member of that workspace.' },
            requestId: 'req-switch-403',
          },
          403
        );
      }
      state.profile = { ...state.profile, current_workspace_id: body.workspaceId ?? WS_ID };
      return json(route, { success: true, profile: state.profile });
    }

    if (pathname === '/api/repositories' && method === 'GET') {
      return json(route, {
        success: true,
        count: state.repositories.length,
        repositories: state.repositories,
      });
    }

    if (pathname.startsWith('/api/repositories/') && pathname.endsWith('/failures')) {
      return json(route, { success: true, repoId: 'repo-1', failureCount: 0, failures: [] });
    }

    if (pathname === '/api/diagnose/history' && method === 'GET') {
      return json(route, {
        success: true,
        count: state.diagnoses.length,
        diagnoses: state.diagnoses,
      });
    }

    if (pathname === '/api/diagnose/adhoc' && method === 'POST') {
      const nextStatus = state.adhocStatuses.shift();
      if (nextStatus) {
        const code = nextStatus === 413 ? 'PAYLOAD_TOO_LARGE' : nextStatus === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR';
        return json(
          route,
          {
            success: false,
            error: {
              code,
              message:
                nextStatus === 413
                  ? 'Log payload is too large.'
                  : nextStatus === 429
                    ? 'Rate limit reached. Wait a moment and retry.'
                    : 'Diagnosis backend temporarily unavailable.',
            },
            requestId: `req-${nextStatus}`,
          },
          nextStatus
        );
      }
      return json(route, state.adhocSuccess);
    }

    if (pathname === '/api/health') {
      return json(route, {
        status: 'healthy',
        service: 'Hopper API',
        version: '1.0.0',
        dependencies: {
          database: { isHealthy: true, latencyMs: 2, hasPgvector: true },
          coordination: { isHealthy: true, backend: 'postgres' },
          queue: { isHealthy: true, backend: 'postgres' },
        },
      });
    }

    if (pathname === '/api/notifications') {
      return json(route, { success: true, notifications: [], unreadCount: 0 });
    }
    if (pathname === '/api/feedback/capabilities') {
      return json(route, {
        success: true,
        capabilities: { isFeedbackAdmin: false, isSecurityReviewer: false, securityStorageConfigured: true },
      });
    }
    if (pathname === '/api/organizations') {
      return json(route, { success: true, count: 0, organizations: [] });
    }

    return json(
      route,
      { success: false, error: { code: 'NOT_FOUND', message: `Unmocked route ${method} ${pathname}` } },
      404
    );
  });

  return state;
}

test.describe('Wave 5 & Wave 6 UI contracts', () => {
  test('unified 413/429/503 errors show requestId and preserve pasted log input', async ({ page }) => {
    const state = await setupWave5Mock(page, { adhocStatuses: [413, 429, 503] });
    await page.goto('/app/investigations');

    const marker = 'PRESERVED_LOG_MARKER: error TS2345 in auth.ts';
    await page.getByLabel('CI log').fill(marker);

    const expectations = [
      { status: 413, title: 'Log exceeds the 500,000 character limit' },
      { status: 429, title: 'Rate limit reached' },
      { status: 503, title: 'Diagnosis service unavailable' },
    ];
    for (const item of expectations) {
      await page.getByRole('button', { name: /run diagnosis/i }).click();
      await expect(page.getByRole('heading', { name: item.title })).toBeVisible();
      await expect(page.getByText(`req-${item.status}`).first()).toBeVisible();
      await expect(page.getByRole('button', { name: /copy request id/i })).toBeVisible();
      await expect(page.getByLabel('CI log')).toHaveValue(marker);
    }
    expect(state.adhocStatuses).toHaveLength(0);
  });

  test('workspace switch rolls back on 403 and succeeds from the command palette', async ({ page }) => {
    const state = await setupWave5Mock(page, { denySwitch: true });
    await page.goto('/app/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    const openNav = page.getByRole('button', { name: /open navigation/i });
    if (await openNav.isVisible()) await openNav.click();

    const trigger = page.locator('#workspace-selector');
    await expect(trigger).toContainText('Core Platform');
    await trigger.click();
    const listbox = page.getByRole('listbox', { name: /workspaces/i });
    await expect(listbox).toBeVisible();
    await listbox.getByRole('option', { name: /platform infra/i }).click();

    await expect(
      page.getByText('You are not a member of that workspace, so Hopper kept your current workspace.')
    ).toBeVisible();
    await expect(trigger).toContainText('Core Platform');

    state.denySwitch = false;
    if (await page.getByRole('button', { name: /close navigation/i }).isVisible()) {
      await page.getByRole('button', { name: /close navigation/i }).click();
    }

    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: /command palette/i });
    await expect(palette).toBeVisible();
    await page.keyboard.type('Switch workspace: Platform Infra');
    await palette.getByRole('option', { name: /platform infra/i }).click();

    if (await openNav.isVisible()) await openNav.click();
    await expect(trigger).toContainText('Platform Infra');
    await expect(
      page.getByText('You are not a member of that workspace, so Hopper kept your current workspace.')
    ).toHaveCount(0);
  });

  test('Quick Start offers Reconnect GitHub when sync returns SYNC_REAUTH_REQUIRED', async ({ page }) => {
    await setupWave5Mock(page, {
      repositories: [],
      diagnoses: [],
      syncStatus: 'completed',
      syncEnqueueError: {
        status: 409,
        code: 'SYNC_REAUTH_REQUIRED',
        message: 'GitHub authorization expired or was revoked.',
      },
    });
    await page.goto('/app/overview');

    const strip = page.getByTestId('quick-start-strip');
    await expect(strip).toBeVisible();
    await strip.getByRole('button', { name: /sync github/i }).click();

    await expect(strip.getByRole('link', { name: /reconnect github/i })).toBeVisible();
    await expect(strip).toContainText('GitHub authorization expired. Reconnect GitHub to resume sync.');
  });

  test('repository sync conflict resolves to a disabled live Syncing state', async ({ page }) => {
    await setupWave5Mock(page, {
      repositories: [
        {
          id: 'repo-wave6',
          org_id: 'org-wave6',
          workspace_id: WS_ID,
          github_repo_id: 909,
          full_name: 'acme/platform',
          default_branch: 'main',
          is_active: true,
        },
      ],
      syncEnqueueError: {
        status: 409,
        code: 'SYNC_ALREADY_ACTIVE',
        message: 'A GitHub repository sync is already active.',
      },
    });
    await page.goto('/app/repositories');

    await page.getByRole('button', { name: /sync now/i }).click();
    await expect(page.getByText('Sync already running', { exact: true })).toBeVisible();
    const syncing = page.getByRole('button', { name: /syncing/i });
    await expect(syncing).toBeVisible();
    await expect(syncing).toBeDisabled();
  });

  test('split-pane ad-hoc diagnosis shows sample preset, fallback provenance, confidence, and fix actions', async ({ page }) => {
    await setupWave5Mock(page);
    await page.goto('/app/investigations');

    await page.getByRole('button', { name: 'TypeScript build error' }).click();
    await expect(page.getByLabel('CI log')).toHaveValue(/error TS2345/);
    await page.getByRole('button', { name: /run diagnosis/i }).click();

    await expect(page.getByTestId('split-inspector')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Scrubbed log evidence' })).toBeVisible();
    await expect(page.locator('[data-evidence="true"]').first()).toBeVisible();

    const diagnosisTab = page.getByRole('tab', { name: 'Diagnosis' });
    if (await diagnosisTab.isVisible()) await diagnosisTab.click();

    await expect(page.getByRole('heading', { name: 'Diagnosis result' })).toBeVisible();
    const badge = page.getByTestId('provenance-badge');
    await expect(badge).toHaveAttribute('data-provenance', 'fallback');
    await expect(badge).toContainText('Heuristic fallback');
    await expect(page.getByText('No AI provider is configured in this test environment.')).toBeVisible();
    await expect(page.getByText('medium · 70%')).toBeVisible();
    await expect(page.getByText('TypeScript build failed because req.user.login can be undefined.')).toBeVisible();
    await expect(page.getByRole('button', { name: /copy fix prompt/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /copy markdown summary/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /open signature history/i })).toBeVisible();
  });
});
