import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import { query } from '../src/db/client.js';

function createToken(userId: string) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      sub: userId,
      email: `${userId}@hopper.local`,
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', DEFAULT_DEV_JWT_SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

/**
 * Last-owner invariant under concurrency: two requests that each demote or
 * remove one of the last two owners must serialise so exactly one succeeds and
 * the workspace never ends up with zero owners.
 */
describe('Workspace last-owner concurrency invariant', () => {
  let server: ReturnType<ReturnType<typeof createServer>['listen']>;
  let port: number;
  const createdUserIds: string[] = [];
  const createdWorkspaceIds: string[] = [];

  const base = () => `http://127.0.0.1:${port}`;

  async function provisionProfile(): Promise<{ profileId: string; token: string }> {
    const userId = crypto.randomUUID();
    createdUserIds.push(userId);
    const token = createToken(userId);
    const res = await fetch(`${base()}/api/user/profile`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    return { profileId: data.profile.id, token };
  }

  async function createWorkspaceWithTwoOwners() {
    const ownerA = await provisionProfile();
    const ownerB = await provisionProfile();

    const created = await fetch(`${base()}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerA.token}` },
      body: JSON.stringify({ name: `Owner Invariant ${Date.now()}`, type: 'organization' }),
    });
    expect(created.status).toBe(201);
    const workspaceId = ((await created.json()) as any).workspace.id;
    createdWorkspaceIds.push(workspaceId);

    const added = await fetch(`${base()}/api/workspaces/${workspaceId}/members`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerA.token}`,
      },
      body: JSON.stringify({ userId: ownerB.profileId, role: 'owner' }),
    });
    expect(added.status).toBe(201);

    return { workspaceId, ownerA, ownerB };
  }

  async function ownerCount(workspaceId: string): Promise<number> {
    const res = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM workspace_members
        WHERE workspace_id = $1 AND role = 'owner'`,
      [workspaceId]
    );
    return parseInt(res.rows[0]?.count ?? '0', 10);
  }

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
  });

  afterAll(async () => {
    try {
      if (createdWorkspaceIds.length > 0) {
        await query('DELETE FROM workspace_members WHERE workspace_id = ANY($1::uuid[])', [
          createdWorkspaceIds,
        ]);
        await query('DELETE FROM workspaces WHERE id = ANY($1::uuid[])', [createdWorkspaceIds]);
      }
      if (createdUserIds.length > 0) {
        await query('DELETE FROM user_profiles WHERE user_id = ANY($1::text[])', [createdUserIds]);
      }
    } catch {
      // Best-effort cleanup only.
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('allows one concurrent demotion and rejects the other with 409', async () => {
    const { workspaceId, ownerA, ownerB } = await createWorkspaceWithTwoOwners();

    const [resA, resB] = await Promise.all([
      fetch(`${base()}/api/workspaces/${workspaceId}/members/${ownerA.profileId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerA.token}` },
        body: JSON.stringify({ role: 'admin' }),
      }),
      fetch(`${base()}/api/workspaces/${workspaceId}/members/${ownerB.profileId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerB.token}` },
        body: JSON.stringify({ role: 'admin' }),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    expect(await ownerCount(workspaceId)).toBe(1);
  });

  it('allows one concurrent leave and rejects the other with 409', async () => {
    const { workspaceId, ownerA, ownerB } = await createWorkspaceWithTwoOwners();

    const [resA, resB] = await Promise.all([
      fetch(`${base()}/api/workspaces/${workspaceId}/members/${ownerA.profileId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerA.token}` },
      }),
      fetch(`${base()}/api/workspaces/${workspaceId}/members/${ownerB.profileId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerB.token}` },
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    expect(await ownerCount(workspaceId)).toBe(1);
  });
});
