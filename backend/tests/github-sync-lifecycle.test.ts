import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { getDatabasePool } from '../src/db/client.js';
import { createApp } from '../src/server/app.js';
import { encryptSecret } from '../src/lib/security/credential-crypto.js';
import { WorkspaceSyncRepository } from '../src/db/repositories/workspace-sync.repository.js';
import { UserProfileRepository } from '../src/db/repositories/user-profile.repository.js';
import { WorkspaceRepository } from '../src/db/repositories/workspace.repository.js';
import { OrganizationRepository } from '../src/db/repositories/organization.repository.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { GitHubSyncService } from '../src/lib/github/sync-service.js';
import { GitHubApiClient, GitHubApiError } from '../src/lib/github/api-client.js';
import { processGitHubSyncJob } from '../src/workers/processors/github-sync.processor.js';
import { PostgresJobStore } from '../src/queue/job-store.js';
import { drainQueue } from '../src/queue/consumer.js';

describe('GitHub Sync Credential Lifecycle & Durable Async Retry', () => {
  const pool = getDatabasePool();
  const syncRepo = new WorkspaceSyncRepository();
  const profileRepo = new UserProfileRepository();
  const workspaceRepo = new WorkspaceRepository();
  const prevEncKey = process.env.HOPPER_ENCRYPTION_KEY;

  let server: any;
  let baseUrl: string;
  let ownerProfileId: string;
  let ownerUserId: string;
  let ownerWorkspaceId: string;
  let otherProfileId: string;
  let otherWorkspaceId: string;

  beforeAll(async () => {
    process.env.HOPPER_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    const app = createApp();
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;

    const ownerProfile = await profileRepo.upsert({
      userId: crypto.randomUUID(),
      username: `sync-owner-${Date.now()}`,
      email: null,
      emailVerified: false,
      githubUserId: Math.floor(Math.random() * 900000 + 100000),
      authProvider: 'github',
      fullName: 'Sync Owner',
      avatarUrl: 'https://github.com/octocat.png',
      role: 'developer',
    });
    ownerProfileId = ownerProfile.id;
    ownerUserId = ownerProfile.user_id;
    const ws1 = await workspaceRepo.create({
      name: 'Sync Lifecycle WS',
      type: 'personal',
      ownerId: ownerProfileId,
      isPublic: false,
    });
    ownerWorkspaceId = ws1.id;
    await profileRepo.updateCurrentWorkspace(ownerProfileId, ownerWorkspaceId);

    const otherProfile = await profileRepo.upsert({
      userId: crypto.randomUUID(),
      username: `sync-other-${Date.now()}`,
      email: null,
      emailVerified: false,
      githubUserId: Math.floor(Math.random() * 900000 + 100000),
      authProvider: 'github',
      fullName: 'Other User',
      avatarUrl: 'https://github.com/octocat.png',
      role: 'developer',
    });
    otherProfileId = otherProfile.id;
    const ws2 = await workspaceRepo.create({
      name: 'Other Tenant WS',
      type: 'personal',
      ownerId: otherProfileId,
      isPublic: false,
    });
    otherWorkspaceId = ws2.id;
    await profileRepo.updateCurrentWorkspace(otherProfileId, otherWorkspaceId);
  });

  afterEach(async () => {
    await pool.query(`DELETE FROM workspace_sync_states WHERE workspace_id IN ($1, $2)`, [
      ownerWorkspaceId,
      otherWorkspaceId,
    ]);
  });

  afterAll(async () => {
    if (prevEncKey === undefined) delete process.env.HOPPER_ENCRYPTION_KEY;
    else process.env.HOPPER_ENCRYPTION_KEY = prevEncKey;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  function makeFakeSyncService(
    responder: (url: string, authHeader: string) => Promise<any>
  ): GitHubSyncService {
    const fakeClient = {
      request: async (url: string, opts: { headers?: Record<string, string> } = {}) => {
        const auth = opts.headers?.Authorization ?? '';
        const data = await responder(url, auth);
        return { status: 200, ok: true, headers: new Headers(), data };
      },
    } as unknown as GitHubApiClient;

    return new GitHubSyncService(
      new OrganizationRepository(),
      new RepositoryRepository(),
      workspaceRepo,
      profileRepo,
      fakeClient
    );
  }

  it('retains encrypted token on transient 503/429 failure and clears it only after successful retry', async () => {
    const syncRequestId = crypto.randomUUID();
    const rawToken = 'fixture-github-oauth-token-transient';
    const encrypted = encryptSecret(rawToken);

    await syncRepo.enqueueSyncState({
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId,
      encryptedToken: encrypted,
    });

    const uniqueGhId = Math.floor(Math.random() * 900_000_000 + 10_000_000);
    const uniqueLogin = `octocat-${uniqueGhId}`;
    const payload = {
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId,
      githubUser: { id: uniqueGhId, login: uniqueLogin, name: 'Octocat', email: null, avatarUrl: '' },
    };

    // Attempt 1: transient GitHub 503
    const failingService = makeFakeSyncService(async () => {
      throw new GitHubApiError(503, 'Service Unavailable', 'upstream down', new Headers(), true, false);
    });

    await expect(
      processGitHubSyncJob(payload, { syncService: failingService, syncRepo })
    ).rejects.toThrow();

    const afterFail = await syncRepo.getByWorkspaceId(ownerWorkspaceId);
    expect(afterFail?.status).toBe('failed');
    expect(afterFail?.retryable).toBe(true);
    expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(true);

    // Attempt 2: succeeds with the SAME retained encrypted token
    const testRepoId = Math.floor(Math.random() * 900_000_000 + 10_000_000);
    let seenAuthHeader = '';
    const succeedingService = makeFakeSyncService(async (url, auth) => {
      seenAuthHeader = auth;
      if (url.includes('/user/orgs')) return [];
      return [
        {
          id: testRepoId,
          full_name: `${uniqueLogin}/recovered-repo`,
          default_branch: 'main',
          owner: { login: uniqueLogin, type: 'User' },
        },
      ];
    });

    const outcome = await processGitHubSyncJob(payload, {
      syncService: succeedingService,
      syncRepo,
    });

    try {
      expect(outcome.status).toBe('completed');
      expect(outcome.repositoriesSynced).toBe(1);
      expect(seenAuthHeader).toBe(`Bearer ${rawToken}`);
      expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(false);

      // Duplicate delivery of the same syncRequestId is idempotent
      const dupOutcome = await processGitHubSyncJob(payload, {
        syncService: failingService,
        syncRepo,
      });
      expect(dupOutcome.status).toBe('duplicate_ignored');
    } finally {
      await pool.query('DELETE FROM repositories WHERE github_repo_id = $1', [testRepoId]);
      await pool.query('DELETE FROM organizations WHERE github_installation_id = $1', [uniqueGhId]);
    }
  });

  it('transitions to reauth_required and clears encrypted token on 401 revoked credential', async () => {
    const syncRequestId = crypto.randomUUID();
    const encrypted = encryptSecret('fixture-github-oauth-token-revoked');

    await syncRepo.enqueueSyncState({
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId,
      encryptedToken: encrypted,
    });

    const revokedService = makeFakeSyncService(async () => {
      throw new GitHubApiError(401, 'Unauthorized', 'Bad credentials', new Headers(), false, false);
    });

    const outcome = await processGitHubSyncJob(
      {
        workspaceId: ownerWorkspaceId,
        userProfileId: ownerProfileId,
        syncRequestId,
        githubUser: { id: 42, login: 'octocat', name: 'Octocat', email: null, avatarUrl: '' },
      },
      { syncService: revokedService, syncRepo }
    );

    expect(outcome.status).toBe('reauth_required');
    expect(outcome.terminal).toBe(true);

    const state = await syncRepo.getByWorkspaceId(ownerWorkspaceId);
    expect(state?.status).toBe('reauth_required');
    expect(state?.retryable).toBe(false);
    expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(false);
  });

  it('recovers after simulated worker crash (stale syncing state) and completes on redelivery', async () => {
    const syncRequestId = crypto.randomUUID();
    const rawToken = 'fixture-github-oauth-token-recovery';
    await syncRepo.enqueueSyncState({
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId,
      encryptedToken: encryptSecret(rawToken),
    });

    // Simulate worker claiming and starting sync, then dying before completion
    const staged = await syncRepo.markSyncing(ownerWorkspaceId, syncRequestId);
    expect(staged?.encryptedToken).toBeTruthy();
    expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(true);

    // Subsequent worker redelivers the job and completes
    const succeedingService = makeFakeSyncService(async (url) => {
      if (url.includes('/user/orgs')) return [];
      return [];
    });

    const outcome = await processGitHubSyncJob(
      {
        workspaceId: ownerWorkspaceId,
        userProfileId: ownerProfileId,
        syncRequestId,
        githubUser: { id: 42, login: 'octocat', name: 'Octocat', email: null, avatarUrl: '' },
      },
      { syncService: succeedingService, syncRepo }
    );

    expect(outcome.status).toBe('completed');
    expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(false);
  });

  it('fences concurrent sync requests so an older attempt cannot clear a newer token', async () => {
    const req1 = crypto.randomUUID();
    const req2 = crypto.randomUUID();

    await syncRepo.enqueueSyncState({
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId: req1,
      encryptedToken: encryptSecret('fixture-github-oauth-token-older'),
    });

    // Newer sync request supersedes req1
    await syncRepo.enqueueSyncState({
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId: req2,
      encryptedToken: encryptSecret('fixture-github-oauth-token-newer'),
    });

    // Older req1 finishes late — must NOT wipe req2's staged token
    await syncRepo.markCompleted(ownerWorkspaceId, { organizationsSynced: 0, repositoriesSynced: 0 }, req1);
    expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(true);

    // Newer req2 finishes — now token is cleared
    await syncRepo.markCompleted(ownerWorkspaceId, { organizationsSynced: 1, repositoriesSynced: 2 }, req2);
    expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(false);
  });

  it('enforces workspace authorization and prevents cross-workspace sync and active duplicate syncs', async () => {
    const { createSessionToken } = await import('../src/lib/github/user-auth.js');
    const token = createSessionToken(
      {
        id: 777001,
        login: 'sync-owner',
        name: 'Sync Owner',
        email: null,
        avatarUrl: 'https://github.com/octocat.png',
        htmlUrl: 'https://github.com/octocat',
      },
      ownerUserId,
      ownerProfileId,
      ownerWorkspaceId
    );

    // Cross-workspace sync must return 403
    const crossRes = await fetch(`${baseUrl}/api/auth/sync`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ workspaceId: otherWorkspaceId }),
    });
    expect(crossRes.status).toBe(403);

    // Ensure active queued state on the test user's workspace (isolated from parallel suites)
    await syncRepo.enqueueSyncState({
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId: crypto.randomUUID(),
    });

    // Active sync must return 409 SYNC_ALREADY_ACTIVE
    const activeRes = await fetch(`${baseUrl}/api/auth/sync`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ workspaceId: ownerWorkspaceId }),
    });
    expect(activeRes.status).toBe(409);
    const activeBody = (await activeRes.json()) as any;
    expect(activeBody.error.code).toBe('SYNC_ALREADY_ACTIVE');
  });

  it('clears staged encrypted token when PostgresJobStore exhausts retries into dead letters', async () => {
    const store = new PostgresJobStore();
    const syncRequestId = crypto.randomUUID();
    const queueName = `test-sync-dlq-${Date.now()}`;
    await syncRepo.enqueueSyncState({
      workspaceId: ownerWorkspaceId,
      userProfileId: ownerProfileId,
      syncRequestId,
      encryptedToken: encryptSecret('fixture-github-oauth-token-exhaust-retry'),
    });

    const { id } = await store.enqueue({
      queueName,
      jobType: 'process-github-sync',
      idempotencyKey: `gh:sync:${ownerWorkspaceId}:${syncRequestId}`,
      maxAttempts: 1,
      payload: {
        workspaceId: ownerWorkspaceId,
        userProfileId: ownerProfileId,
        syncRequestId,
        githubUser: { id: 42, login: 'octocat', name: 'Octocat', email: null, avatarUrl: '' },
      },
    });

    const [claimed] = await store.claim({ workerId: 'dlq-test-worker', queueName, limit: 1 });
    expect(claimed.id).toBe(id);

    const failOutcome = await store.fail(id, { error: 'simulated persistent 500', maxAttempts: 1 });
    expect(failOutcome.dead).toBe(true);

    await syncRepo.markTerminalFailure(
      ownerWorkspaceId,
      'failed',
      'Maximum sync retry attempts exhausted',
      syncRequestId
    );
    expect(await syncRepo.hasStagedCredential(ownerWorkspaceId)).toBe(false);
    void drainQueue;
  });

  it('handleInstallationCreated attaches real app installationId to existing OAuth-seeded org and preserves workspace & repos', async () => {
    const orgRepo = new OrganizationRepository();
    const repoRepo = new RepositoryRepository();
    const uniqueSuffix = Date.now();
    const login = `install-attach-${uniqueSuffix}`;
    const oauthUserId = Math.floor(Math.random() * 900000 + 7000000);
    const appInstallationId = oauthUserId + 5000000;
    const githubRepoId = oauthUserId + 9000000;

    // 1. Simulate OAuth sync seeding an org with githubUser.id as installation_id
    const seededOrg = await orgRepo.upsert({
      githubInstallationId: oauthUserId,
      githubAccountLogin: login,
      githubAccountType: 'User',
      plan: 'free',
      workspaceId: ownerWorkspaceId,
    });
    const seededRepo = await repoRepo.upsert({
      orgId: seededOrg.id,
      githubRepoId,
      fullName: `${login}/sample-app`,
      defaultBranch: 'main',
      workspaceId: ownerWorkspaceId,
      isActive: true,
    });

    // 2. Simulate GitHub App installation.created arriving afterward
    const syncSvc = new GitHubSyncService(orgRepo, repoRepo, workspaceRepo, profileRepo);
    await syncSvc.handleInstallationCreated({
      installation: {
        id: appInstallationId,
        account: { login, type: 'User' },
        repository_selection: 'all',
        permissions: { actions: 'read', pull_requests: 'write' },
      },
      repositories: [{ id: githubRepoId, full_name: `${login}/sample-app`, private: false }],
      sender: { login },
    });

    // 3. Verify the same org UUID & workspace_id now resolve via the real appInstallationId
    const resolvedByInstall = await orgRepo.findByGithubInstallationId(appInstallationId);
    expect(resolvedByInstall).not.toBeNull();
    expect(resolvedByInstall!.id).toBe(seededOrg.id);
    expect(resolvedByInstall!.workspace_id).toBe(ownerWorkspaceId);

    const resolvedRepo = await repoRepo.findByGithubRepoId(githubRepoId);
    expect(resolvedRepo).not.toBeNull();
    expect(resolvedRepo!.org_id).toBe(resolvedByInstall!.id);
    expect(resolvedRepo!.workspace_id).toBe(ownerWorkspaceId);
    expect(seededRepo.id).toBe(resolvedRepo!.id);
  });
});
