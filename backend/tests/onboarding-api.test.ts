import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import { createPool } from '../src/db/client.js';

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

describe('Adaptive Onboarding API & RLS (/api/onboarding)', () => {
  let server: any;
  let port: number;
  const suffix = Math.floor(Math.random() * 899999 + 100000).toString();
  const userAId = `a0a0a0a0-0000-4000-8000-${suffix}000001`;
  const userBId = `b0b0b0b0-0000-4000-8000-${suffix}000002`;
  const tokenA = createToken(userAId, `onboard_a_${suffix}@example.com`);
  const tokenB = createToken(userBId, `onboard_b_${suffix}@example.com`);

  let workspaceAId: string;
  let workspaceBId: string;

  const url = (path: string) => `http://127.0.0.1:${port}/api/onboarding${path}`;

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;

    // Provision profiles and private workspaces for A and B
    await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const wsARes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: `WS A ${suffix}`, type: 'personal', isPublic: false }),
    });
    workspaceAId = ((await wsARes.json()) as { workspace: { id: string } }).workspace.id;

    await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const wsBRes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ name: `WS B ${suffix}`, type: 'personal', isPublic: false }),
    });
    workspaceBId = ((await wsBRes.json()) as { workspace: { id: string } }).workspace.id;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await fetch(url(''));
    expect(res.status).toBe(401);
  });

  it('persists user-global and workspace-scoped onboarding guidance states', async () => {
    const now = new Date().toISOString();
    const putWelcome = await fetch(url(''), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        workspaceId: null,
        guidanceId: 'welcome.v1',
        guidanceVersion: 1,
        lifecycleStatus: 'completed',
        firstShownAt: now,
        lastShownAt: now,
        completedAt: now,
      }),
    });
    expect(putWelcome.status).toBe(200);

    const putTour = await fetch(url(''), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        workspaceId: workspaceAId,
        guidanceId: 'workspace-tour.v1',
        guidanceVersion: 1,
        lifecycleStatus: 'skipped',
        dismissedAt: now,
        expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
      }),
    });
    expect(putTour.status).toBe(200);

    const getRes = await fetch(url(`?workspaceId=${workspaceAId}`), {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as { records: Array<{ guidance_id: string; lifecycle_status: string }> };
    expect(body.records.some((r) => r.guidance_id === 'welcome.v1' && r.lifecycle_status === 'completed')).toBe(true);
    expect(body.records.some((r) => r.guidance_id === 'workspace-tour.v1' && r.lifecycle_status === 'skipped')).toBe(true);
  });

  it('prevents User B from reading or modifying User A workspace onboarding state', async () => {
    const getCross = await fetch(url(`?workspaceId=${workspaceAId}`), {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(getCross.status).toBe(403);

    const putCross = await fetch(url(''), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({
        workspaceId: workspaceAId,
        guidanceId: 'workspace-tour.v1',
        guidanceVersion: 1,
        lifecycleStatus: 'completed',
      }),
    });
    expect(putCross.status).toBe(403);

    // User B's own list must not include User A's records
    const getB = await fetch(url(`?workspaceId=${workspaceBId}`), {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(getB.status).toBe(200);
    const bodyB = (await getB.json()) as { records: Array<{ guidance_id: string }> };
    expect(bodyB.records.length).toBe(0);
  });

  it('enforces PostgreSQL RLS under non-superuser hopper_app role', async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE hopper_app');
      await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userBId]);
      const res = await client.query('SELECT * FROM user_onboarding_states');
      expect(res.rows.length).toBe(0);
      await client.query('COMMIT');
    } finally {
      client.release();
      await pool.end();
    }
  });

  it('rejects malformed guidanceId or lifecycleStatus with 400', async () => {
    const badRes = await fetch(url(''), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        guidanceId: 'bad id with spaces!!',
        lifecycleStatus: 'invalid_state',
      }),
    });
    expect(badRes.status).toBe(400);
  });

  it('resets onboarding state for User A without touching User A workspaces', async () => {
    const resetRes = await fetch(url('/reset'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ workspaceId: workspaceAId }),
    });
    expect(resetRes.status).toBe(200);

    const getRes = await fetch(url(`?workspaceId=${workspaceAId}`), {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const body = (await getRes.json()) as { records: unknown[] };
    expect(body.records.length).toBe(0);

    // Verify workspace still exists
    const wsRes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(wsRes.status).toBe(200);
    const wsData = (await wsRes.json()) as { workspaces: Array<{ id: string }> };
    expect(wsData.workspaces.some((w) => w.id === workspaceAId)).toBe(true);
  });
});
