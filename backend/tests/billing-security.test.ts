import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import { OrganizationRepository } from '../src/db/repositories/organization.repository.js';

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

describe('Billing Checkout Security (/api/billing/checkout)', () => {
  let server: any;
  let port: number;
  const suffix = Math.floor(Math.random() * 899999 + 100000).toString();
  const userA = `11111111-0000-4000-8000-${suffix}000001`;
  const userB = `22222222-0000-4000-8000-${suffix}000002`;
  const tokenA = createToken(userA, `bill_a_${suffix}@example.com`);
  const tokenB = createToken(userB, `bill_b_${suffix}@example.com`);
  let orgAId: string;

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;

    await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const wsRes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: `Billing WS ${suffix}`, type: 'personal', isPublic: false }),
    });
    const wsId = ((await wsRes.json()) as { workspace: { id: string } }).workspace.id;

    const orgRepo = new OrganizationRepository();
    const org = await orgRepo.upsert({
      githubInstallationId: Number(`88${suffix}`),
      githubAccountLogin: `bill-org-${suffix}`,
      githubAccountType: 'Organization',
      workspaceId: wsId,
    });
    orgAId = org.id;

    await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects unauthenticated checkout requests with 401', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/billing/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orgId: orgAId, orgLogin: `bill-org-${suffix}`, plan: 'pro_dev' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects cross-tenant checkout attempts with 403', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/billing/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ orgId: orgAId, orgLogin: `bill-org-${suffix}`, plan: 'pro_dev' }),
    });
    expect(res.status).toBe(403);
  });

  it('rejects untrusted redirect origins on successUrl', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/billing/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        orgId: orgAId,
        orgLogin: `bill-org-${suffix}`,
        plan: 'pro_dev',
        successUrl: 'https://evil.attacker.example/phish',
      }),
    });
    expect(res.status).toBe(400);
  });

  it('allows authorized owner checkout with valid same-origin redirect', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/billing/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        orgId: orgAId,
        orgLogin: `bill-org-${suffix}`,
        plan: 'pro_dev',
        successUrl: 'http://localhost:5173/app/settings/billing?success=true',
      }),
    });
    expect(res.status).toBe(200);
  });

  it('blocks checkout when subscription gate is enforced as inactive', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/billing/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
        'x-enforce-subscription-gate': 'true',
      },
      body: JSON.stringify({
        orgId: orgAId,
        orgLogin: `bill-org-${suffix}`,
        plan: 'pro_dev',
        successUrl: 'http://localhost:5173/app/settings/billing?success=true',
      }),
    });
    expect(res.status).toBe(503);
    const body = (await res.json()) as any;
    expect(body.status).toBe('inactive');
  });
});
