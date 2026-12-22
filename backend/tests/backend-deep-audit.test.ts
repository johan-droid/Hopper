import crypto from 'node:crypto';
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  hasFeedbackAdminAccess,
  hasSecurityReviewerAccess,
} from '../src/lib/feedback/role-guards.js';
import {
  fetchGitHubUser,
  generateSignedOAuthState,
  parseSignedOAuthState,
} from '../src/lib/github/user-auth.js';
import { GitHubSyncService } from '../src/lib/github/sync-service.js';
import { GitHubApiClient, defaultGitHubApiClient } from '../src/lib/github/api-client.js';
import {
  fetchWorkflowDefinition,
  fetchCommitModifiedFiles,
} from '../src/lib/github/log-fetcher.js';
import { renderGitHubPrComment } from '../src/lib/github/pr-reporter.js';
import { isPrivateOrReservedIp, assertSafeOutboundUrl } from '../src/lib/security/ssrf-guard.js';
import {
  DEFAULT_DEV_JWT_SECRET,
  extractAuthToken,
  verifyJwtToken,
} from '../src/server/middleware/auth.js';
import { createApp } from '../src/server/app.js';
import { createSessionToken } from '../src/lib/github/user-auth.js';
import { WorkspaceSyncRepository } from '../src/db/repositories/workspace-sync.repository.js';
import { PostgresJobStore } from '../src/queue/job-store.js';
import { query } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrator.js';
import { FailureSignatureRepository } from '../src/db/repositories/failure-signature.repository.js';
import {
  OwnerPrivilegeRequiredError,
  WorkspaceRepository,
} from '../src/db/repositories/workspace.repository.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { processGitHubSyncJob } from '../src/workers/processors/github-sync.processor.js';
import { requireWorkspaceRole } from '../src/server/middleware/rbac.js';
import fs from 'node:fs';
import path from 'node:path';

const savedEnv = {
  NODE_ENV: process.env.NODE_ENV,
  JWT_SECRET: process.env.JWT_SECRET,
  SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET,
  FRONTEND_URL: process.env.FRONTEND_URL,
  HOPPER_FEEDBACK_ADMIN_USER_IDS: process.env.HOPPER_FEEDBACK_ADMIN_USER_IDS,
  HOPPER_SECURITY_REVIEWER_USER_IDS: process.env.HOPPER_SECURITY_REVIEWER_USER_IDS,
};

afterEach(() => {
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('Backend Deep Audit Regression Suite', () => {
  it('BE-001: rejects mutable username spoofing for Feedback Admin and Security Reviewer env allowlists', () => {
    process.env.HOPPER_FEEDBACK_ADMIN_USER_IDS = 'alice-admin,11111111-1111-4111-8111-111111111111';
    process.env.HOPPER_SECURITY_REVIEWER_USER_IDS = 'sec-lead,22222222-2222-4222-8222-222222222222';

    const spoofedProfile = {
      id: '99999999-9999-4999-8999-999999999999',
      user_id: '88888888-8888-4888-8888-888888888888',
      username: 'alice-admin',
      is_feedback_admin: false,
      is_security_reviewer: false,
    } as any;

    expect(hasFeedbackAdminAccess(spoofedProfile)).toBe(false);
    expect(hasSecurityReviewerAccess({ ...spoofedProfile, username: 'sec-lead' })).toBe(false);

    expect(
      hasFeedbackAdminAccess({
        ...spoofedProfile,
        id: '11111111-1111-4111-8111-111111111111',
      })
    ).toBe(true);
    expect(
      hasSecurityReviewerAccess({
        ...spoofedProfile,
        user_id: '22222222-2222-4222-8222-222222222222',
      })
    ).toBe(true);
  });

  it('BE-002: WorkspaceSyncRepository preserves staged token only for the same user_profile_id', async () => {
    const ownerProfileId = crypto.randomUUID();
    const otherProfileId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const ownerUserId = crypto.randomUUID();
    const otherUserId = crypto.randomUUID();
    const syncRepo = new WorkspaceSyncRepository();

    await query('INSERT INTO auth.users (id, email) VALUES ($1, $2), ($3, $4)', [
      ownerUserId,
      `owner-${ownerUserId.slice(0, 8)}@example.test`,
      otherUserId,
      `other-${otherUserId.slice(0, 8)}@example.test`,
    ]);
    await query(
      `INSERT INTO user_profiles (id, user_id, username) VALUES ($1, $2, $3), ($4, $5, $6)`,
      [
        ownerProfileId,
        ownerUserId,
        `owner_${ownerUserId.slice(0, 6)}`,
        otherProfileId,
        otherUserId,
        `other_${otherUserId.slice(0, 6)}`,
      ]
    );
    await query(
      `INSERT INTO workspaces (id, name, type, owner_id) VALUES ($1, 'BE-002 WS', 'organization', $2)`,
      [workspaceId, ownerProfileId]
    );

    try {
      await syncRepo.enqueueSyncState({
        workspaceId,
        userProfileId: ownerProfileId,
        syncRequestId: crypto.randomUUID(),
        encryptedToken: 'v1:k1:iv:tag:owner-secret',
      });

      // Same owner preserves token
      await syncRepo.enqueueSyncState({
        workspaceId,
        userProfileId: ownerProfileId,
        syncRequestId: crypto.randomUUID(),
        preserveExistingToken: true,
      });
      const afterOwner = await query<{ encrypted_github_token: string | null }>(
        'SELECT encrypted_github_token FROM workspace_sync_states WHERE workspace_id = $1',
        [workspaceId]
      );
      expect(afterOwner.rows[0]?.encrypted_github_token).toBe('v1:k1:iv:tag:owner-secret');

      // Different member must NOT inherit owner's staged encrypted token
      await syncRepo.enqueueSyncState({
        workspaceId,
        userProfileId: otherProfileId,
        syncRequestId: crypto.randomUUID(),
        preserveExistingToken: true,
      });
      const afterOther = await query<{ encrypted_github_token: string | null }>(
        'SELECT encrypted_github_token FROM workspace_sync_states WHERE workspace_id = $1',
        [workspaceId]
      );
      expect(afterOther.rows[0]?.encrypted_github_token).toBeNull();
    } finally {
      await query('DELETE FROM workspace_sync_states WHERE workspace_id = $1', [workspaceId]);
      await query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
      await query('DELETE FROM user_profiles WHERE id = ANY($1::uuid[])', [[ownerProfileId, otherProfileId]]);
      await query('DELETE FROM auth.users WHERE id = ANY($1::uuid[])', [[ownerUserId, otherUserId]]);
    }
  });

  it('BE-003: GitHubSyncService refuses to write into a foreign workspace org and scopes removal by orgId', async () => {
    const repoUpsert = vi.fn().mockResolvedValue({
      id: 'repo-1',
      github_repo_id: 1,
      full_name: 'userb/own',
      default_branch: 'main',
      workspace_id: 'ws-b',
    });
    const repoDeactivate = vi.fn().mockResolvedValue(true);
    const orgUpsert = vi.fn().mockImplementation(async (input: any) => ({
      id: input.githubAccountLogin === 'foreign-org' ? 'org-foreign' : 'org-personal-b',
      github_account_login: input.githubAccountLogin,
      github_account_type: input.githubAccountType,
      github_installation_id: input.githubInstallationId,
      workspace_id: input.githubAccountLogin === 'foreign-org' ? 'ws-a' : 'ws-b',
    }));
    const orgRepo: any = {
      upsert: orgUpsert,
      findByGithubInstallationId: vi.fn().mockImplementation(async (id: number) =>
        id === 999 ? { id: 'org-foreign', workspace_id: 'ws-a', github_account_login: 'foreign-org' } : null
      ),
      recordAuditEvent: vi.fn().mockResolvedValue(undefined),
    };
    const repoRepo: any = {
      upsert: repoUpsert,
      findByGithubRepoId: vi.fn().mockResolvedValue(null),
      updateSyncMetadata: vi.fn().mockResolvedValue(null),
      deactivateByGithubRepoId: repoDeactivate,
    };
    const wsRepo: any = { listByUserId: vi.fn().mockResolvedValue([{ id: 'ws-b' }]) };
    const profileRepo: any = { updateCurrentWorkspace: vi.fn().mockResolvedValue(null) };
    const apiClient: any = {
      request: vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/user/orgs')) {
          return { data: [{ id: 999, login: 'foreign-org', type: 'Organization' }] };
        }
        return {
          data: [
            { id: 101, full_name: 'foreign-org/secret', default_branch: 'main', owner: { login: 'foreign-org', type: 'Organization' } },
            { id: 102, full_name: 'userb/own', default_branch: 'main', owner: { login: 'userb', type: 'User' } },
          ],
        };
      }),
    };

    const service = new GitHubSyncService(orgRepo, repoRepo, wsRepo, profileRepo, apiClient);
    const result = await service.syncUserGitHubResources({
      githubToken: 'ghp_live_token_example_1234567890',
      githubUser: { id: 202, login: 'userb', name: 'User B', email: null, avatarUrl: '', htmlUrl: '' },
      userProfileId: 'profile-b',
      workspaceId: 'ws-b',
    });

    expect(result.organizations.map((o) => o.login)).toEqual(['userb']);
    expect(result.repositories.map((r) => r.fullName)).toEqual(['userb/own']);
    expect(repoUpsert).toHaveBeenCalledTimes(1);

    await service.handleRepositoriesRemoved({
      installation: { id: 999 },
      repositories_removed: [{ id: 101, full_name: 'foreign-org/secret' }],
    });
    expect(repoDeactivate).toHaveBeenCalledWith(101, 'org-foreign');
  });

  it('BE-004: fetchGitHubUser never marks unverified emails verified and OAuth state rejects default secret in production', async () => {
    vi.spyOn(defaultGitHubApiClient, 'request').mockImplementation(async (url: string) => {
      if (url.endsWith('/user')) {
        return {
          status: 200,
          ok: true,
          headers: new Headers(),
          data: { id: 777, login: 'unverified-user', name: 'Unverified', email: 'unverified@example.test' },
        };
      }
      return {
        status: 200,
        ok: true,
        headers: new Headers(),
        data: [{ email: 'unverified@example.test', primary: true, verified: false }],
      };
    });

    const user = await fetchGitHubUser('ghp_real_token_12345678901234567890');
    expect(user.emailVerified).toBe(false);

    // Reject trailing garbage in OAuth timestamp
    const valid = generateSignedOAuthState('test-secret-value');
    const [nonce, ts, sig] = valid.split('.');
    expect(parseSignedOAuthState(`${nonce}.${ts}abc.${sig}`, 600, 'test-secret-value').valid).toBe(false);

    // Production refuses missing or default JWT secret for OAuth state
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    delete process.env.SUPABASE_JWT_SECRET;
    expect(() => generateSignedOAuthState()).toThrow(/must be explicitly configured/i);
    process.env.JWT_SECRET = DEFAULT_DEV_JWT_SECRET;
    expect(() => generateSignedOAuthState()).toThrow(/must be explicitly configured/i);
  });

  it('BE-005: handles malformed cookies safely, supports ES256 ieee-p1363 JWTs, and enforces expectedIssuer', () => {
    expect(extractAuthToken({ headers: { cookie: 'hopper_session=%E0%A4%A' } } as any)).toBeNull();

    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        sub: '33333333-3333-4333-8333-333333333333',
        aud: 'authenticated',
        exp: now + 300,
        iss: 'https://issuer.example.test',
      })
    ).toString('base64url');
    const sig = crypto.sign('SHA256', Buffer.from(`${header}.${payload}`), {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    });
    const es256Jwt = `${header}.${payload}.${sig.toString('base64url')}`;
    const verified = verifyJwtToken(es256Jwt, {
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      expectedIssuer: 'https://issuer.example.test',
    });
    expect(verified.sub).toBe('33333333-3333-4333-8333-333333333333');

    // Missing iss must fail when expectedIssuer is explicitly specified
    const payloadNoIss = Buffer.from(
      JSON.stringify({
        sub: '33333333-3333-4333-8333-333333333333',
        aud: 'authenticated',
        exp: now + 300,
      })
    ).toString('base64url');
    const sigNoIss = crypto.sign('SHA256', Buffer.from(`${header}.${payloadNoIss}`), {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    });
    expect(() =>
      verifyJwtToken(`${header}.${payloadNoIss}.${sigNoIss.toString('base64url')}`, {
        publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
        expectedIssuer: 'https://issuer.example.test',
      })
    ).toThrow(/issuer/i);
  });

  it('BE-006: PostgresJobStore.fail and retry fence stale workers atomically', async () => {
    const store = new PostgresJobStore();
    const key = `audit-fence-${crypto.randomUUID()}`;
    const { id } = await store.enqueue({
      idempotencyKey: key,
      maxAttempts: 1,
      payload: {
        installationId: 717171,
        orgLogin: 'audit-org',
        accountType: 'Organization',
        repoFullName: 'audit-org/repo',
        githubRepoId: 717171,
        workflowName: 'CI',
        jobName: 'test',
        stepName: 'run',
        githubRunId: 1,
        githubJobId: 1,
        githubRunAttempt: 1,
        commitSha: 'a'.repeat(40),
        branch: 'main',
        conclusion: 'failure',
      },
    });

    try {
      const claimed = (await store.claim({ workerId: 'owner-worker', limit: 100 })).find((j) => j.id === id);
      expect(claimed).toBeDefined();

      // Stale worker cannot retry or fail/dead-letter the job owned by owner-worker
      await store.retry(id, 60, 'stale retry', 'stale-worker');
      const failOutcome = await store.fail(id, { error: 'stale failure' }, 'stale-worker');
      expect(failOutcome.dead).toBe(false);

      const state = await query<{ status: string; locked_by: string; attempts: number }>(
        'SELECT status, locked_by, attempts FROM hopper_job_queue WHERE id = $1',
        [id]
      );
      expect(state.rows[0].status).toBe('processing');
      expect(state.rows[0].locked_by).toBe('owner-worker');
      expect(Number(state.rows[0].attempts)).toBe(1);

      const deadRows = await query('SELECT id FROM hopper_job_dead_letters WHERE job_id = $1', [id]);
      expect(deadRows.rows).toHaveLength(0);
    } finally {
      await query('DELETE FROM hopper_job_dead_letters WHERE job_id = $1', [id]);
      await query('DELETE FROM hopper_job_queue WHERE id = $1', [id]);
    }
  });

  it('BE-007: log-fetcher blocks workflow path traversal and returns empty array on failure', async () => {
    const reqSpy = vi.spyOn(defaultGitHubApiClient, 'request').mockRejectedValue(new Error('network error'));

    const traversed = await fetchWorkflowDefinition({
      installationToken: 'ghs_live_token_1234567890',
      repoFullName: 'acme/service',
      workflowPathOrName: '.github/workflows/../../secrets.yml',
    });
    expect(traversed).toBeNull();
    expect(reqSpy).not.toHaveBeenCalled();

    const files = await fetchCommitModifiedFiles({
      installationToken: 'ghs_live_token_1234567890',
      repoFullName: 'acme/service',
      commitSha: 'a'.repeat(40),
    });
    expect(files).toEqual([]);
  });

  it('BE-008: diagnose history and signatures reject invalid inputs with 400 instead of 500', async () => {
    const app = createApp();
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const uid = crypto.randomUUID();
    const token = createSessionToken(
      { id: 555111, login: 'audit-user', name: 'Audit User', email: null, avatarUrl: '', htmlUrl: '' },
      uid,
      crypto.randomUUID(),
      crypto.randomUUID()
    );

    try {
      const histRes = await fetch(`http://127.0.0.1:${port}/api/diagnose/history?workspaceId=not-a-uuid`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(histRes.status).toBe(400);

      const sigRes = await fetch(`http://127.0.0.1:${port}/api/signatures/%E0%A4%A`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(sigRes.status).toBe(400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await query('DELETE FROM user_profiles WHERE user_id = $1', [uid]);
      await query('DELETE FROM auth.users WHERE id = $1', [uid]);
    }
  });

  it('BE-009: SSRF guard blocks IPv6 transition ranges and trailing dots; GitHubApiClient tightens prod host check', async () => {
    expect(isPrivateOrReservedIp('64:ff9b::127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('2002:7f00:0001::')).toBe(true);
    expect(isPrivateOrReservedIp('::127.0.0.1')).toBe(true);
    await expect(assertSafeOutboundUrl('https://localhost./secret', { skipDnsLookup: true })).rejects.toThrow();

    process.env.NODE_ENV = 'production';
    const client = new GitHubApiClient();
    await expect(client.request('http://api.github.com/user')).rejects.toThrow(/Disallowed protocol/i);
    await expect(client.request('https://127.0.0.1/user')).rejects.toThrow(/Disallowed target host/i);
    await expect(client.request('https://user:pass@api.github.com/user')).rejects.toThrow(/Embedded credentials/i);
  });

  it('BE-010: pr-reporter allows configured FRONTEND_URL origin in dashboard link and blocks unknown hosts', () => {
    process.env.FRONTEND_URL = 'https://hopper-app.vercel.app';
    const baseParams = {
      repoFullName: 'acme/service',
      workflowName: 'CI',
      jobName: 'test',
      stepName: 'vitest',
      commitSha: 'a'.repeat(40),
      runUrl: 'https://github.com/acme/service/actions/runs/1',
      flakinessScore: 10,
      historicalStats: { totalOccurrences: 1, uniquePrsAffected: 1, sameShaRetryPasses: 0 },
      diagnosis: {
        error_category: 'test_assertion' as const,
        summary: '',
        root_cause_clues: 'Assertion failed',
        confirmed_observations: [],
        alternative_hypotheses: [],
        confidence: { level: 'high' as const, score: 90, reasoning: 'exact' },
        likely_flaky_test: { test_name: null, is_likely_flaky: false, reasoning: 'deterministic' },
        relevant_log_lines: [
          { line_number: 1, content: 'fail 1', explanation: 'first' },
          { line_number: 2, content: 'fail 2', explanation: 'second' },
          { line_number: 3, content: 'fail 3', explanation: 'third' },
        ],
        suggested_next_check: 'Check assertion',
        verification_steps: [],
        local_repro_command: null,
        uncertainty_warnings: [],
        disproving_evidence: [],
      },
    };

    const allowedMd = renderGitHubPrComment({
      ...baseParams,
      dashboardReportUrl: 'https://hopper-app.vercel.app/app/failures/123',
    });
    expect(allowedMd).toContain('https://hopper-app.vercel.app/app/failures/123');

    const blockedMd = renderGitHubPrComment({
      ...baseParams,
      dashboardReportUrl: 'https://phishing.example/app/failures/123',
    });
    expect(blockedMd).not.toContain('phishing.example');
    expect(blockedMd).toContain('https://hopper.dev/reports');
  });

  it('BE-012/015/016: sanitizes spoofed x-request-id, scopes /api/index rewrite, checks empty Bearer CSRF, and enforces 413/headers', async () => {
    const app = createApp({ serverless: true });
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      // BE-012: invalid caller x-request-id replaced on both response header and error envelope
      const spoofRes = await fetch(`http://127.0.0.1:${port}/api/does-not-exist`, {
        headers: { 'x-request-id': 'bad id with spaces & <script>' },
      });
      expect(spoofRes.status).toBe(404);
      const echoId = spoofRes.headers.get('x-request-id') || '';
      expect(echoId).toMatch(/^hopper-/);
      expect(spoofRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(spoofRes.headers.get('x-frame-options')).toBe('DENY');

      // BE-015: /api/index-other must NOT be rewritten to /api-other
      const prefixRes = await fetch(`http://127.0.0.1:${port}/api/index-other`);
      expect(prefixRes.status).toBe(404);
      const prefixBody = (await prefixRes.json()) as any;
      expect(prefixBody.error.code).toBe('NOT_FOUND');

      // BE-016: whitespace-only Bearer header with session cookie does NOT bypass CSRF check
      const csrfRes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer    ',
          Cookie: 'hopper_session=dummy-cookie-value',
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ name: 'csrf' }),
      });
      expect(csrfRes.status).toBe(403);
      const csrfBody = (await csrfRes.json()) as any;
      expect(csrfBody.error.code).toBe('CSRF_ORIGIN_MISMATCH');

      // Oversized body rejected cleanly with 413
      const bigRes = await fetch(`http://127.0.0.1:${port}/api/diagnose/adhoc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawLog: 'x'.repeat(1_200_000) }),
      });
      expect(bigRes.status).toBe(413);
      const bigBody = (await bigRes.json()) as any;
      expect(bigBody.error.code).toBe('PAYLOAD_TOO_LARGE');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('BE-013: validateRuntimeConfig rejects DEFAULT_DEV_JWT_SECRET in production', () => {
    const savedExtra = {
      DATABASE_URL: process.env.DATABASE_URL,
      GITHUB_APP_WEBHOOK_SECRET: process.env.GITHUB_APP_WEBHOOK_SECRET,
      GITHUB_APP_PRIVATE_KEY: process.env.GITHUB_APP_PRIVATE_KEY,
      HOPPER_ENCRYPTION_KEY: process.env.HOPPER_ENCRYPTION_KEY,
      CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
      SUPABASE_JWT_PUBLIC_KEY: process.env.SUPABASE_JWT_PUBLIC_KEY,
    };
    try {
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgresql://runner:pw@db.example.com/hopper';
      process.env.GITHUB_APP_WEBHOOK_SECRET = 'wh-secret';
      process.env.GITHUB_APP_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----';
      process.env.HOPPER_ENCRYPTION_KEY = 'a'.repeat(64);
      process.env.FRONTEND_URL = 'https://app.hopper.example';
      process.env.CORS_ALLOWED_ORIGINS = 'https://app.hopper.example';
      process.env.GROQ_API_KEY = 'gsk_real_key_fixture';
      process.env.JWT_SECRET = DEFAULT_DEV_JWT_SECRET;
      delete process.env.SUPABASE_JWT_SECRET;
      delete process.env.SUPABASE_JWT_PUBLIC_KEY;

      expect(() => createApp()).toThrow(/development default/i);
    } finally {
      for (const [k, v] of Object.entries(savedExtra)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('BE-019: runMigrations fails fast on short HOPPER_APP_PASSWORD before executing any SQL', async () => {
    const prevPw = process.env.HOPPER_APP_PASSWORD;
    const executed: string[] = [];
    try {
      process.env.HOPPER_APP_PASSWORD = 'too-short';
      await expect(
        runMigrations(
          {
            query: async (sql: string) => {
              executed.push(sql);
              return { rows: [], rowCount: 0 };
            },
          },
          process.cwd()
        )
      ).rejects.toThrow(/at least 16 characters/i);
      expect(executed).toEqual([]);
    } finally {
      if (prevPw === undefined) delete process.env.HOPPER_APP_PASSWORD;
      else process.env.HOPPER_APP_PASSWORD = prevPw;
    }
  });

  it('BE-020/022: addAttachment locks parent rows FOR UPDATE and rejects non-finite embeddings', async () => {
    const feedbackSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/db/repositories/feedback.repository.ts'),
      'utf8'
    );
    const securitySrc = fs.readFileSync(
      path.join(process.cwd(), 'src/db/repositories/security-report.repository.ts'),
      'utf8'
    );
    expect(feedbackSrc).toMatch(/SELECT id, user_profile_id FROM feedback_submissions WHERE id = \$1 FOR UPDATE/);
    expect(securitySrc).toMatch(/SELECT id, reporter_profile_id FROM security_reports WHERE id = \$1 FOR UPDATE/);

    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const repo = new FailureSignatureRepository({
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [{ id: 'sig-1' }] as any, rowCount: 1 };
      },
    });

    const sim = await repo.findSimilarByEmbedding('repo-1', [0.1, Number.NaN, 0.2]);
    expect(sim).toEqual([]);
    expect(queries).toHaveLength(0);

    await repo.upsert({
      repoId: 'repo-1',
      signatureHash: 'a'.repeat(64),
      normalizedTemplate: 'err',
      errorCategory: 'test_assertion',
      embedding: [0.1, Number.POSITIVE_INFINITY, 0.2],
    });
    expect(queries).toHaveLength(1);
    expect(queries[0].params?.[5]).toBeNull();
  });

  it('BE-024: addMemberGuarded and updateMemberRoleGuarded reject non-owner mutation of owner inside advisory lock', async () => {
    const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const targetId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const wsId = 'cccc0000-0000-4000-8000-000000000001';
    const mockExecutor = {
      query: async (sql: string) => {
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
        if (sql.includes('SELECT owner_id FROM workspaces')) {
          return { rows: [{ owner_id: ownerId }], rowCount: 1 };
        }
        if (sql.includes("WHERE workspace_id = $1 AND role = 'owner'")) {
          return { rows: [{ user_id: ownerId }, { user_id: targetId }], rowCount: 2 };
        }
        if (sql.includes('SELECT role FROM workspace_members')) {
          return { rows: [{ role: 'owner' }], rowCount: 1 };
        }
        throw new Error(`Unexpected mutation query: ${sql}`);
      },
    };
    const wsRepo = new WorkspaceRepository(mockExecutor as any);

    await expect(
      wsRepo.addMemberGuarded(
        { workspaceId: wsId, userId: targetId, role: 'viewer' },
        { actorIsOwner: false }
      )
    ).rejects.toBeInstanceOf(OwnerPrivilegeRequiredError);

    await expect(
      wsRepo.updateMemberRoleGuarded(wsId, targetId, 'viewer', { actorIsOwner: false })
    ).rejects.toBeInstanceOf(OwnerPrivilegeRequiredError);

    await expect(
      wsRepo.removeMemberGuarded(wsId, targetId, { actorIsOwner: false })
    ).rejects.toBeInstanceOf(OwnerPrivilegeRequiredError);
  });

  it('BE-025: repoRepo.linkWorkspace enforces expectedWorkspaceId CAS predicate', async () => {
    const repo = new RepositoryRepository({
      query: async () => ({ rows: [], rowCount: 0 }),
    });
    await expect(
      repo.linkWorkspace('repo-1', 'ws-attacker', 'ws-old')
    ).rejects.toThrow(/removed or changed/i);
  });

  it('BE-026: processGitHubSyncJob fails closed if actor was removed or demoted to viewer after enqueue', async () => {
    let syncCalled = false;
    let markedStatus = '';
    const outcome = await processGitHubSyncJob(
      {
        syncRequestId: 'req-1',
        workspaceId: '11111111-1111-4111-8111-111111111111',
        userProfileId: '22222222-2222-4222-8222-222222222222',
        githubUser: { id: 1, login: 'ex-member' },
      },
      {
        syncRepo: {
          getByWorkspaceId: async () => null,
          markSyncing: async () => ({
            workspaceId: '11111111-1111-4111-8111-111111111111',
            userProfileId: '22222222-2222-4222-8222-222222222222',
            status: 'syncing',
            encryptedToken: null,
            revokedAt: null,
          }),
          markTerminalFailure: async (_ws: string, status: string) => {
            markedStatus = status;
          },
        } as any,
        workspaceRepo: {
          getUserRoleInWorkspace: async () => null,
        } as any,
        syncService: {
          syncUserGitHubResources: async () => {
            syncCalled = true;
            throw new Error('should not execute');
          },
        } as any,
      }
    );
    expect(outcome.status).toBe('reauth_required');
    expect(outcome.terminal).toBe(true);
    expect(markedStatus).toBe('reauth_required');
    expect(syncCalled).toBe(false);
  });

  it('BE-027/028: telemetry joins scope org_login and requireWorkspaceRole validates UUID', async () => {
    const telemetrySrc = fs.readFileSync(
      path.join(process.cwd(), 'src/server/routes/telemetry.ts'),
      'utf8'
    );
    expect(telemetrySrc).toContain('LOWER(o.github_account_login) = LOWER(q.org_login)');
    expect(telemetrySrc).toContain('LOWER(o.github_account_login) = LOWER(d.org_login)');

    const mw = requireWorkspaceRole(['owner']);
    let capturedErr: any = null;
    await mw(
      {
        user: { id: 'u-1' },
        userProfileId: 'p-1',
        params: { workspaceId: 'not-a-uuid' },
      } as any,
      {} as any,
      (err?: any) => {
        capturedErr = err;
      }
    );
    expect(capturedErr?.statusCode).toBe(400);
  });

  it('BE-029/030/031/032: validates malformed bodies/query arrays, protects logout against garbage revocation, and guards protected endpoints (negative authz)', async () => {
    const app = createApp({ serverless: true });
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      // Negative authz: core private endpoints must fail closed with 401 when unauthenticated
      for (const route of [
        '/api/user/profile',
        '/api/workspaces',
        '/api/organizations',
        '/api/repositories',
        '/api/onboarding',
        '/api/notifications',
        '/api/feedback',
        '/api/admin/feedback',
        '/api/security-reports',
        '/api/admin/security-reports',
        '/api/telemetry/overview?workspaceId=11111111-1111-4111-8111-111111111111',
      ]) {
        const res = await fetch(`http://127.0.0.1:${port}${route}`);
        expect(res.status, `Expected 401 for unauthenticated ${route}`).toBe(401);
      }

      // BE-030: POST /api/auth/github/token with no JSON body returns 400 (not 500)
      const tokRes = await fetch(`http://127.0.0.1:${port}/api/auth/github/token`, {
        method: 'POST',
      });
      expect(tokRes.status).toBe(400);

      // BE-032: array query param on /api/auth/github/callback fails cleanly (401/400, not 500)
      const cbRes = await fetch(
        `http://127.0.0.1:${port}/api/auth/github/callback?code=abc&state[]=x&state[]=y`,
        { headers: { Accept: 'application/json' } }
      );
      expect(cbRes.status).toBe(401);

      // BE-029: logout with non-JWT garbage Bearer does not throw 500 or write to DB
      const logoutRes = await fetch(`http://127.0.0.1:${port}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: 'Bearer not-a-jwt-garbage' },
      });
      expect(logoutRes.status).toBe(200);

      // BE-031: verify cron and webhook routes scrub error messages and avoid duplicate org lookup
      const cronSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/cron.ts'), 'utf8');
      const whSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/webhooks.ts'), 'utf8');
      expect(cronSrc).toContain('scrubSecrets');
      expect(whSrc).toContain('cachedOrg');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
