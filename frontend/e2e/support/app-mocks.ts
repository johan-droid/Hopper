import type { Page, Route } from '@playwright/test';

export const USER_ID = '00000000-0000-4000-8000-000000000001';
export const PROFILE_ID = '11111111-1111-4111-8111-111111111111';
export const WS_ID = '33333333-3333-4333-8333-333333333333';
export const ORG_ID = '44444444-4444-4444-8444-444444444444';
export const REPO_ID = 'repo-1';
export const FAILURE_ID = '55555555-5555-4555-8555-555555555555';
export const SIGNATURE_ID = 'sig-1';

export const PROFILE = {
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

export const WORKSPACE = {
  id: WS_ID,
  name: 'Core Platform',
  type: 'organization',
  owner_id: PROFILE_ID,
  description: 'Production CI intelligence',
  is_public: false,
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
};

export const REPOSITORY = {
  id: REPO_ID,
  org_id: ORG_ID,
  workspace_id: WS_ID,
  github_repo_id: 101,
  full_name: 'acme-eng/core-api',
  default_branch: 'main',
  is_active: true,
  created_at: '2026-11-01T00:00:00.000Z',
};

export const FAILURE = {
  id: FAILURE_ID,
  githubRunId: 5001,
  githubJobId: 6001,
  workflowName: 'CI Suite',
  jobName: 'integration-tests',
  failedStepName: 'Run Vitest',
  commitSha: 'c0ffee1122334455667788990011223344556677',
  branch: 'main',
  prNumber: 77,
  actorLogin: 'gracehopper',
  exitCode: 1,
  durationMs: 42000,
  failedAt: '2026-12-15T00:00:00.000Z',
  sanitizedLogSnippet: 'FAIL auth.spec.ts\nAssertionError: expected 200 got 401',
};

export const DIAGNOSIS = {
  id: 'diag-1',
  failureId: FAILURE_ID,
  repoFullName: 'acme-eng/core-api',
  workflowName: 'CI Suite',
  jobName: 'integration-tests',
  failedStepName: 'Run Vitest',
  commitSha: 'c0ffee1122334455667788990011223344556677',
  branch: 'main',
  prNumber: 77,
  signatureHash: 'sha256:abc123def456',
  errorCategory: 'test_assertion',
  flakinessScore: 25,
  rootCauseClues: 'Token expiry check failed under clock drift.',
  likelyFlakyTest: 'auth.spec.ts',
  suggestedNextCheck: 'Inspect JWT leeway configuration.',
  localReproCommand: 'npx vitest run auth.spec.ts',
  llmModelUsed: 'groq/llama-3.3-70b-versatile',
  promptTokens: 320,
  completionTokens: 90,
  createdAt: '2026-12-15T00:00:00.000Z',
};

export const SIGNATURE = {
  id: SIGNATURE_ID,
  signatureHash: 'sha256:abc123def4567890abcdef1234567890abcdef1234567890abcdef1234567890',
  normalizedTemplate: 'AssertionError: expected 200 got 401',
  testIdentifier: 'auth.spec.ts › rejects expired token',
  errorCategory: 'test_assertion',
  flakinessScore: 25,
  totalOccurrences: 3,
  mainBranchOccurrences: 2,
  uniquePrsAffected: 1,
  sameShaRetryPasses: 1,
  cachedRootCause: 'Token expiry check failed under clock drift.',
  cachedNextCheck: 'Inspect JWT leeway configuration.',
  firstSeenAt: '2026-12-10T00:00:00.000Z',
  lastSeenAt: '2026-12-15T00:00:00.000Z',
  occurrenceCount: 3,
  crossRunTimeline: [
    {
      id: 'occ-1',
      githubRunId: 5001,
      githubJobId: 6001,
      workflowName: 'CI Suite',
      jobName: 'integration-tests',
      failedStepName: 'Run Vitest',
      commitSha: 'c0ffee1122334455667788990011223344556677',
      branch: 'main',
      prNumber: 77,
      exitCode: 1,
      durationMs: 42000,
      failedAt: '2026-12-15T00:00:00.000Z',
      sanitizedLogSnippet: 'AssertionError: expected 200 got 401',
    },
  ],
};

export const TELEMETRY = {
  success: true,
  workspaceId: WS_ID,
  generatedAt: '2026-12-15T00:00:00.000Z',
  queue: { pending: 1, processing: 0, completed: 19, failed: 0, dead: 0, deadLetters: 0 },
  aiGateway: {
    windowDays: 7,
    totalRequests: 6,
    successCount: 6,
    failedCount: 0,
    avgLatencyMs: 280,
    promptTokens: 2400,
    completionTokens: 700,
    circuitBreakers: [{ providerId: 'groq', state: 'closed', consecutiveFailures: 0 }],
  },
  pipeline: { repositories: 1, activeRepositories: 1, failures7d: 1, diagnoses7d: 1 },
  recentEvents: [],
};

export const HEALTH = {
  status: 'healthy',
  service: 'Hopper API',
  version: '1.0.0',
  environment: 'test',
  dependencies: {
    database: { status: 'healthy', isHealthy: true, latencyMs: 3, hasPgvector: true },
    coordination: { status: 'healthy', isHealthy: true, backend: 'postgres' },
    queue: { status: 'healthy', isHealthy: true, backend: 'postgres' },
  },
};

export interface MockAppOptions {
  repositories?: 'default' | 'empty' | 'error';
  diagnoses?: 'default' | 'empty';
  onboardingComplete?: boolean;
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

/**
 * Intercepts all API traffic for authenticated route tests. The browser proves
 * its session through `/api/auth/session` (same contract as the HttpOnly
 * cookie session); no localStorage token is ever seeded.
 */
export async function setupMockApp(page: Page, options: MockAppOptions = {}) {
  const repositories = options.repositories ?? 'default';
  const diagnoses = options.diagnoses ?? 'default';

  await page.addInitScript(
    ({ wsId, complete }) => {
      if (complete) {
        window.localStorage.setItem(
          `hopper_onboarding_state_v1:${wsId}`,
          JSON.stringify({ tourVersion: 1, status: 'completed', dismissedGuides: [] })
        );
        window.localStorage.setItem('hopper_onboarding_welcome_dismissed', 'true');
      } else {
        window.localStorage.removeItem(`hopper_onboarding_state_v1:${wsId}`);
        window.localStorage.removeItem('hopper_onboarding_welcome_dismissed');
      }
      window.localStorage.removeItem('hopper_auth_token');
    },
    { wsId: WS_ID, complete: options.onboardingComplete !== false }
  );

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();

    if (pathname === '/api/auth/session' || pathname === '/api/auth/me') {
      return json(route, {
        success: true,
        authenticated: true,
        user: { id: USER_ID, login: 'gracehopper', email: 'grace@hopper.dev' },
        profile: PROFILE,
        currentWorkspaceId: WS_ID,
        currentWorkspace: WORKSPACE,
        workspaces: [WORKSPACE],
      });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      return json(route, { success: true, message: 'Logged out successfully' });
    }

    if (pathname === '/api/auth/sync-status' && method === 'GET') {
      return json(route, {
        success: true,
        sync: {
          workspaceId: WS_ID,
          status: 'completed',
          organizationsSynced: 1,
          repositoriesSynced: 1,
          lastError: null,
          startedAt: '2026-12-15T00:00:00.000Z',
          completedAt: '2026-12-15T00:00:02.000Z',
          updatedAt: '2026-12-15T00:00:02.000Z',
        },
      });
    }

    if (pathname === '/api/onboarding' && method === 'GET') {
      const onboardingRecords =
        options.onboardingComplete === false
          ? []
          : [
              { guidance_id: 'welcome.v1', guidance_version: 1, lifecycle_status: 'completed' },
              { guidance_id: 'workspace-tour.v1', guidance_version: 4, lifecycle_status: 'completed' },
            ];
      return json(route, { success: true, records: onboardingRecords });
    }

    if (pathname === '/api/onboarding' && ['PUT', 'POST', 'PATCH'].includes(method)) {
      return json(route, { success: true });
    }

    if (pathname === '/api/workspaces' && method === 'GET') {
      return json(route, { success: true, count: 1, workspaces: [WORKSPACE] });
    }

    if (pathname === `/api/workspaces/${WS_ID}/members` && method === 'GET') {
      return json(route, {
        success: true,
        count: 1,
        members: [
          {
            id: 'mem-1',
            workspace_id: WS_ID,
            user_id: PROFILE_ID,
            role: 'owner',
            username: 'gracehopper',
            full_name: 'Grace Hopper',
            created_at: '2026-11-01T00:00:00.000Z',
          },
        ],
      });
    }

    if (pathname === `/api/workspaces/${WS_ID}` && method === 'GET') {
      return json(route, { success: true, workspace: WORKSPACE });
    }

    if (pathname === '/api/user/profile' && method === 'GET') {
      return json(route, { success: true, profile: PROFILE });
    }

    if (pathname === '/api/health') {
      return json(route, HEALTH);
    }

    if (pathname === '/api/telemetry/overview') {
      return json(route, TELEMETRY);
    }

    if (pathname === '/api/telemetry/audit-logs') {
      return json(route, {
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
      });
    }

    if (pathname === '/api/organizations' && method === 'GET') {
      return json(route, {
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
            installation_status: 'active',
            auto_retry_policy: false,
            has_slack_webhook: false,
            has_discord_webhook: false,
          },
        ],
      });
    }

    if (pathname === '/api/repositories' && method === 'GET') {
      if (repositories === 'error') {
        return json(
          route,
          { success: false, error: { code: 'INTERNAL_ERROR', message: 'Repository inventory unavailable' } },
          500
        );
      }
      if (repositories === 'empty') {
        return json(route, { success: true, count: 0, repositories: [] });
      }
      return json(route, { success: true, count: 1, repositories: [REPOSITORY] });
    }

    if (pathname === `/api/repositories/${REPO_ID}/failures` && method === 'GET') {
      return json(route, {
        success: true,
        repoId: REPO_ID,
        failureCount: 1,
        failures: [FAILURE],
      });
    }

    if (pathname === '/api/diagnose/history' && method === 'GET') {
      return json(route, {
        success: true,
        count: diagnoses === 'empty' ? 0 : 1,
        diagnoses: diagnoses === 'empty' ? [] : [DIAGNOSIS],
      });
    }

    if (pathname === `/api/failures/${FAILURE_ID}` && method === 'GET') {
      return json(route, {
        success: true,
        failure: {
          ...FAILURE,
          repositoryId: REPO_ID,
          repoFullName: REPOSITORY.full_name,
          signatureId: SIGNATURE_ID,
          signatureHash: SIGNATURE.signatureHash,
          errorCategory: 'test_assertion',
          flakinessScore: 25,
        },
        report: {
          id: 'report-1',
          failureId: FAILURE_ID,
          rootCauseClues: DIAGNOSIS.rootCauseClues,
          likelyFlakyTest: DIAGNOSIS.likelyFlakyTest,
          flakyConfidence: 0.18,
          relevantLogLines: [
            {
              line_number: 2,
              content: 'AssertionError: expected 200 got 401',
              explanation: 'The assertion received an unauthorized response.',
            },
          ],
          suggestedNextCheck: DIAGNOSIS.suggestedNextCheck,
          suggestedFix: 'Check the JWT expiry leeway and update the test clock.',
          source: 'ai',
          confidence: {
            level: 'high',
            score: 0.88,
            reasoning: 'The cited assertion directly shows the mismatch.',
          },
          llmModelUsed: DIAGNOSIS.llmModelUsed,
          promptTokens: DIAGNOSIS.promptTokens,
          completionTokens: DIAGNOSIS.completionTokens,
          createdAt: DIAGNOSIS.createdAt,
        },
      });
    }

    if (pathname === `/api/signatures/${SIGNATURE_ID}` && method === 'GET') {
      return json(route, SIGNATURE);
    }

    if (pathname === '/api/diagnose/adhoc' && method === 'POST') {
      return json(route, {
        signatureHash: 'sha256:abc123def4567890abcdef1234567890abcdef1234567890abcdef1234567890',
        detectedFramework: 'vitest',
        detectedExitCode: 1,
        flakinessScore: 18,
        provider: 'groq',
        isFallback: false,
        diagnosis: {
          root_cause_clues: 'The JWT verifier expected an expired token but received active.',
          likely_flaky_test: { is_flaky: false, confidence: 18 },
          relevant_log_lines: [
            {
              line_number: 3,
              content: "AssertionError: expected 'active' to deeply equal 'expired'",
              explanation: 'Direct assertion failure in the verifier test.',
            },
          ],
          recommended_next_checks: ['Check clock drift handling in token verification.'],
          local_repro_command: 'npx vitest run src/auth/jwt-verifier.spec.ts',
        },
      });
    }

    if (pathname === '/api/notifications' && method === 'GET') {
      return json(route, { success: true, notifications: [], unreadCount: 0 });
    }

    if (pathname === '/api/feedback/capabilities' && method === 'GET') {
      return json(route, {
        success: true,
        capabilities: {
          isFeedbackAdmin: false,
          isSecurityReviewer: false,
          securityStorageConfigured: true,
        },
      });
    }

    if (pathname === '/api/feedback' && method === 'GET') {
      return json(route, { success: true, count: 0, submissions: [] });
    }

    if (pathname === '/api/security-reports' && method === 'GET') {
      return json(route, { success: true, count: 0, reports: [] });
    }

    return json(
      route,
      { success: false, error: { code: 'NOT_FOUND', message: `Unmocked route ${method} ${pathname}` } },
      404
    );
  });
}
