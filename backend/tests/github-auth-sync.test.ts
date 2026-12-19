import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../src/server/app.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { SYNTHETIC_GITHUB_USER_ID } from '../src/lib/github/user-auth.js';

describe('GitHub Authentication & Synchronization Engine', () => {
  let server: any;
  let baseUrl: string;
  const repoRepo = new RepositoryRepository();

  async function startOAuth(): Promise<{ state: string; cookie: string }> {
    const res = await fetch(`${baseUrl}/api/auth/github?format=json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { state: string };
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('hopper_oauth_state=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    return { state: data.state, cookie: setCookie.split(';')[0] };
  }

  beforeAll(async () => {
    const app = createApp();
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('initiates GitHub OAuth flow with correct scopes and parameters', async () => {
    const res = await fetch(`${baseUrl}/api/auth/github?format=json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.url).toBeDefined();
    expect(body.url).toContain('https://github.com/login/oauth/authorize');
    expect(body.url).toContain('client_id=');
    expect(body.url).toContain('scope=read%3Auser%2Cuser%3Aemail');
    expect(body.state).toBeDefined();
  });

  it('authenticates via GitHub token, creates profile, default workspace, and enqueues async sync', async () => {
    const res = await fetch(`${baseUrl}/api/auth/github/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'placeholder-github-token:developer-access-token' }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.success).toBe(true);
    expect(data.token).toBeDefined();
    expect(data.user).toBeDefined();
    expect(data.user.login).toBe('johan-droid');
    expect(data.workspaceId).toBeDefined();
    expect(data.sync).toBeDefined();
    expect(['queued', 'failed']).toContain(data.sync.status);

    // Verify session inspection with GET /api/auth/me
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${data.token}` },
    });

    expect(meRes.status).toBe(200);
    const meData = (await meRes.json()) as any;
    expect(meData.success).toBe(true);
    expect(meData.authenticated).toBe(true);
    expect(meData.user.login).toBe('johan-droid');
    expect(meData.user.github_user_id).toBe(SYNTHETIC_GITHUB_USER_ID);
    expect(meData.currentWorkspace).toBeDefined();
    expect(meData.currentWorkspace.id).toBe(data.workspaceId);
    expect(meData.currentWorkspaceId).toBe(data.workspaceId);
    expect(Array.isArray(meData.workspaces)).toBe(true);
  });

  it('handles GitHub OAuth callback with an HttpOnly session cookie and no token in JSON', async () => {
    const { state, cookie } = await startOAuth();
    const res = await fetch(
      `${baseUrl}/api/auth/github/callback?code=mock_oauth_code_123&state=${encodeURIComponent(state)}&format=json`,
      {
        method: 'GET',
        headers: { Accept: 'application/json', Cookie: cookie },
      }
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.success).toBe(true);
    expect(data.token).toBeUndefined();
    expect(data.user.login).toBe('johan-droid');
    expect(data.workspaceId).toBeDefined();
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('hopper_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
  });

  it('executes GitHub resource sync and discovers organizations and repositories', async () => {
    // 1. Authenticate to obtain token
    const authRes = await fetch(`${baseUrl}/api/auth/github/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'placeholder-github-token:sync-token' }),
    });
    const authData = (await authRes.json()) as any;
    const token = authData.token;
    const workspaceId = authData.workspaceId;

    // 2. Execute explicit async sync without passing any manual API token (session is source of truth)
    const { getDatabasePool } = await import('../src/db/client.js');
    const { processGitHubSyncJob } = await import('../src/workers/processors/github-sync.processor.js');
    const pool = getDatabasePool();

    // Ensure clean state for this workspace even when sibling suites run in parallel
    await pool.query(`DELETE FROM workspace_sync_states WHERE workspace_id = $1`, [
      workspaceId,
    ]);

    const syncRes = await fetch(`${baseUrl}/api/auth/sync`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        workspaceId,
      }),
    });

    expect(syncRes.status).toBe(202);
    const syncData = (await syncRes.json()) as any;
    expect(syncData.success).toBe(true);
    expect(syncData.status).toBe('queued');
    expect(syncData.jobId).toBeDefined();

    // Execute queued worker job from the active job store (works with memory or postgres)
    const { getJobStore } = await import('../src/queue/job-store.js');
    const store = getJobStore();
    const claimed = await store.claim({ workerId: 'github-auth-sync-test-1', limit: 50 });
    const job = claimed.find((j) => j.id === syncData.jobId);
    expect(job).toBeDefined();
    const workerOutcome = await processGitHubSyncJob(job!.payload as any);
    await store.complete(job!.id, workerOutcome);
    expect(workerOutcome.status).toBe('completed');
    expect(workerOutcome.organizationsSynced).toBeGreaterThanOrEqual(1);
    expect(workerOutcome.repositoriesSynced).toBeGreaterThanOrEqual(1);

    // 3. Verify repositories are now queryable via RepositoryRepository in the workspace
    const reposInWs = await repoRepo.listByWorkspaceId(workspaceId);
    expect(reposInWs.length).toBeGreaterThanOrEqual(1);
    const hopperRepo = reposInWs.find((r) => r.full_name.includes('Hopper'));
    expect(hopperRepo).toBeDefined();
    expect(hopperRepo?.is_active).toBe(true);

    // 4. Verify API route GET /api/repositories with the authenticated token
    const apiReposRes = await fetch(`${baseUrl}/api/repositories?workspaceId=${workspaceId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(apiReposRes.status).toBe(200);
    const apiReposData = (await apiReposRes.json()) as any;
    expect(apiReposData.success).toBe(true);
    expect(apiReposData.repositories.length).toBeGreaterThanOrEqual(1);
    expect(apiReposData.repositories.some((r: any) => r.full_name.includes('Hopper'))).toBe(true);
  });

  it('rejects unauthenticated sync request with 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/auth/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(401);
  });

  it('rejects token login when token is empty or invalid', async () => {
    const res = await fetch(`${baseUrl}/api/auth/github/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: '' }),
    });
    expect(res.status).toBe(400);
  });

  it('authenticates via dev-login in non-production environments without manual tokens', async () => {
    const res = await fetch(`${baseUrl}/api/auth/dev-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: 'johan-droid' }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.success).toBe(true);
    expect(data.token).toBeDefined();
    expect(data.user.login).toBe('johan-droid');
    expect(data.workspaceId).toBeDefined();
    expect(data.sync.repositoriesSynced).toBeGreaterThanOrEqual(1);

    // Ensure clean state for this workspace before triggering manual sync
    const { getDatabasePool } = await import('../src/db/client.js');
    const pool = getDatabasePool();
    await pool.query(`DELETE FROM workspace_sync_states WHERE workspace_id = $1`, [
      data.workspaceId,
    ]);

    const syncRes = await fetch(`${baseUrl}/api/auth/sync`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${data.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect(syncRes.status).toBe(202);
  });

  it('redirects browser OAuth callback errors to /login instead of returning raw JSON', async () => {
    const res = await fetch(`${baseUrl}/api/auth/github/callback`, {
      method: 'GET',
      headers: { Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
    });

    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('/login?error=');
    expect(location).toContain('Missing%20GitHub%20authorization%20code');
  });

  it('issues OAuth callback session immediately without waiting for slow GitHub sync and never puts raw tokens in queue payloads', async () => {
    const { getDatabasePool } = await import('../src/db/client.js');
    const { processGitHubSyncJob } = await import('../src/workers/processors/github-sync.processor.js');
    const pool = getDatabasePool();

    const { state, cookie: oauthStateCookie } = await startOAuth();
    const t0 = performance.now();
    const res = await fetch(
      `${baseUrl}/api/auth/github/callback?code=mock_oauth_fast_path&state=${encodeURIComponent(state)}&format=json`,
      {
        method: 'GET',
        headers: { Accept: 'application/json', Cookie: oauthStateCookie },
      }
    );
    const callbackMs = performance.now() - t0;

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.success).toBe(true);
    expect(data.sync?.status).toBe('queued');
    expect(callbackMs).toBeLessThan(1500);

    const cookie =
      (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') || ''])
        .flatMap((header) => header.split(/,\s*(?=hopper_session=)/))
        .find((header) => header.startsWith('hopper_session='))
        ?.split(';')[0] ??
      '';
    expect(cookie).toContain('hopper_session=');

    // Verify sync-status reports queued before worker runs
    const statusBefore = await fetch(
      `${baseUrl}/api/auth/sync-status?workspaceId=${data.workspaceId}`,
      { headers: { Cookie: cookie } }
    );
    expect(statusBefore.status).toBe(200);
    const statusBeforeBody = (await statusBefore.json()) as any;
    expect(statusBeforeBody.sync.status).toBe('queued');

    // Verify queue payload from the active job store has NO raw GitHub token
    const { getJobStore } = await import('../src/queue/job-store.js');
    const store = getJobStore();
    const claimed = await store.claim({ workerId: 'github-auth-sync-test-2', limit: 50 });
    const job = claimed.find((j) => j.id === data.sync.jobId);
    expect(job).toBeDefined();
    const serialized = JSON.stringify(job!.payload);
    expect(serialized).not.toContain('ghp_');
    expect(serialized).not.toContain('gho_');
    expect(serialized).not.toContain('accessToken');

    // Run async worker processor and verify sync-status transitions to completed
    const outcome = await processGitHubSyncJob(job!.payload as any);
    await store.complete(job!.id, outcome);
    const statusAfter = await fetch(
      `${baseUrl}/api/auth/sync-status?workspaceId=${data.workspaceId}`,
      { headers: { Cookie: cookie } }
    );
    expect(statusAfter.status).toBe(200);
    const statusAfterBody = (await statusAfter.json()) as any;
    expect(statusAfterBody.sync.status).toBe('completed');
    expect(statusAfterBody.sync.repositoriesSynced).toBeGreaterThanOrEqual(1);
  });
});
