import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';

function createToken(userId: string, email: string) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      sub: userId,
      email,
      aud: 'authenticated',
      role: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', DEFAULT_DEV_JWT_SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

/**
 * /api/user/profile contract: authentication is required, PUT persists profile
 * updates, and the workspace switch validates input and enforces workspace
 * access before changing the active workspace.
 */
describe('User Profile API (/api/user)', () => {
  let server: any;
  let port: number;
  const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();
  const userId = `e5e5e5e5-0000-0000-0000-${runSuffix}000001`;
  const token = createToken(userId, `profile_${runSuffix}@example.com`);

  const api = (path: string) => `http://127.0.0.1:${port}/api/user${path}`;
  const authHeaders = (extra: Record<string, string> = {}) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...extra,
  });

  let workspaceId: string;

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;

    // Establish the profile and a private workspace owned by this user.
    await fetch(api('/profile'), { headers: authHeaders() });
    const wsRes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: `Profile WS ${runSuffix}`, type: 'personal', isPublic: false }),
    });
    const wsData = (await wsRes.json()) as { workspace: { id: string } };
    workspaceId = wsData.workspace.id;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects unauthenticated profile writes with 401', async () => {
    const res = await fetch(api('/profile'), { method: 'PUT' });
    expect(res.status).toBe(401);
  });

  it('PUT /profile updates and returns the persisted profile fields', async () => {
    const res = await fetch(api('/profile'), {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({
        username: `updated_${runSuffix}`,
        fullName: `Updated User ${runSuffix}`,
        bio: 'Writes tests for the profile API.',
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { success: boolean; profile: Record<string, unknown> };
    expect(data.success).toBe(true);
    expect(data.profile.username).toBe(`updated_${runSuffix}`);
    expect(data.profile.full_name).toBe(`Updated User ${runSuffix}`);
    expect(data.profile.bio).toBe('Writes tests for the profile API.');

    // The write survived: a fresh read returns the same values.
    const read = (await (await fetch(api('/profile'), { headers: authHeaders() })).json()) as {
      profile: Record<string, unknown>;
    };
    expect(read.profile.username).toBe(`updated_${runSuffix}`);
    expect(read.profile.bio).toBe('Writes tests for the profile API.');
  });

  it('PATCH /profile/workspace requires workspaceId with 400', async () => {
    const res = await fetch(api('/profile/workspace'), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const data = (await res.json()) as { error: { code: string; message: string } };
    expect(data.error.message).toMatch(/workspaceId is required/);
  });

  it('PATCH /profile/workspace forbids switching to a workspace without access', async () => {
    const res = await fetch(api('/profile/workspace'), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ workspaceId: '00000000-0000-4000-8000-000000000000' }),
    });
    expect(res.status).toBe(403);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/do not have access/);
  });

  it('PATCH /profile/workspace switches the active workspace for an accessible one', async () => {
    const res = await fetch(api('/profile/workspace'), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ workspaceId }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { profile: { current_workspace_id: string } };
    expect(data.profile.current_workspace_id).toBe(workspaceId);

    const read = (await (await fetch(api('/profile'), { headers: authHeaders() })).json()) as {
      profile: { current_workspace_id: string };
    };
    expect(read.profile.current_workspace_id).toBe(workspaceId);
  });
});
