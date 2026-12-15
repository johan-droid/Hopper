import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import http from 'node:http';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import { getDatabasePool } from '../src/db/client.js';

function signTestJwt(claims: Record<string, unknown>) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      aud: 'authenticated',
      role: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...claims,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', DEFAULT_DEV_JWT_SECRET)
    .update(`${h}.${p}`)
    .digest('base64url');
  return `${h}.${p}.${sig}`;
}

describe('Supabase Native GitHub OAuth Sync, Safe Account Linking & Session Lifecycle', () => {
  const suffix = Math.floor(Math.random() * 899999 + 100000).toString();
  const pool = getDatabasePool();
  let server: http.Server;
  let baseUrl: string;

  const createdUserIds: string[] = [];

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address() as any;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (createdUserIds.length > 0) {
      await pool
        .query(`DELETE FROM workspaces WHERE owner_id IN (SELECT id FROM user_profiles WHERE user_id = ANY($1::uuid[]))`, [
          createdUserIds,
        ])
        .catch(() => {});
      await pool
        .query(`DELETE FROM user_profiles WHERE user_id = ANY($1::uuid[])`, [createdUserIds])
        .catch(() => {});
    }
  });

  it('creates Hopper profile, identity record, and workspace via POST /api/auth/supabase/sync and validates session lifecycle', async () => {
    const sub = `e1000000-0000-4000-8000-${suffix}000001`;
    createdUserIds.push(sub);
    const ghNumericId = Number(`91${suffix}`);

    const token = signTestJwt({
      jti: crypto.randomUUID(),
      sub,
      email: `gh_oauth_${suffix}@example.com`,
      email_verified: true,
      app_metadata: { provider: 'github', providers: ['github'] },
      user_metadata: {
        user_name: `gh_dev_${suffix}`,
        full_name: 'GitHub OAuth User',
        provider_id: String(ghNumericId),
      },
    });

    const syncRes = await fetch(`${baseUrl}/api/auth/supabase/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as any;
    expect(syncBody.success).toBe(true);
    expect(syncBody.profile.username).toBe(`gh_dev_${suffix}`);
    expect(syncBody.profile.email_verified).toBe(true);
    expect(syncBody.workspaceId).toBeTruthy();

    // Session persistence works for both /api/auth/session and /api/auth/me
    const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(sessionRes.status).toBe(200);
    expect(((await sessionRes.json()) as any).authenticated).toBe(true);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(meRes.status).toBe(200);

    // Logout revokes session on server
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logoutRes.status).toBe(200);

    const afterLogoutMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(afterLogoutMe.status).toBe(401);

    const afterLogoutSession = (await (
      await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as any;
    expect(afterLogoutSession.authenticated).toBe(false);

    // Expired JWT is rejected on /api/auth/me and marked unauthenticated on /api/auth/session
    const expiredToken = signTestJwt({
      sub,
      email: `gh_oauth_${suffix}@example.com`,
      exp: Math.floor(Date.now() / 1000) - 300,
    });
    expect(
      (await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${expiredToken}` } })).status
    ).toBe(401);
    const expiredSession = (await (
      await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      })
    ).json()) as any;
    expect(expiredSession.authenticated).toBe(false);
  });

  it('refuses to automatically merge an existing unverified email/password account with GitHub OAuth', async () => {
    const emailUserId = `e2000000-0000-4000-8000-${suffix}000002`;
    const ghUserId = `e3000000-0000-4000-8000-${suffix}000003`;
    createdUserIds.push(emailUserId, ghUserId);

    const sharedEmail = `shared_unverified_${suffix}@example.com`;

    const { UserProfileRepository } = await import('../src/db/repositories/user-profile.repository.js');
    const repo = new UserProfileRepository();

    // Provision existing unverified email/password user via UserProfileRepository
    await repo.upsert({
      userId: emailUserId,
      username: `email_user_${suffix}`,
      email: sharedEmail,
      emailVerified: false,
      authProvider: 'email',
    });

    // Incoming GitHub OAuth user claiming the same email (even if verified) MUST NOT auto-merge unverified email account
    const ghToken = signTestJwt({
      sub: ghUserId,
      email: sharedEmail,
      email_verified: true,
      app_metadata: { provider: 'github' },
      user_metadata: { user_name: `gh_attacker_${suffix}`, provider_id: `88${suffix}` },
    });

    const blocked = await repo.resolveAndLinkIdentity({
      userId: ghUserId,
      provider: 'supabase_github',
      providerUserId: `88${suffix}`,
      username: `gh_attacker_${suffix}`,
      email: sharedEmail,
      emailVerified: true,
      githubUserId: Number(`88${suffix}`),
    });
    expect(blocked.status).toBe('link_blocked_unverified_email');

    const verifiedEmailUser = `e4000000-0000-4000-8000-${suffix}000004`;
    const ghVerifiedTarget = `e5000000-0000-4000-8000-${suffix}000005`;
    createdUserIds.push(verifiedEmailUser, ghVerifiedTarget);
    const verifiedSharedEmail = `shared_verified_${suffix}@example.com`;

    await repo.upsert({
      userId: verifiedEmailUser,
      username: `verified_email_${suffix}`,
      email: verifiedSharedEmail,
      emailVerified: true,
      authProvider: 'email',
    });

    // Unverified incoming OAuth claim MUST ALSO be blocked from merging into verified account
    const blockedIncoming = await repo.resolveAndLinkIdentity({
      userId: ghVerifiedTarget,
      provider: 'supabase_github',
      providerUserId: `77${suffix}`,
      username: `gh_unverified_${suffix}`,
      email: verifiedSharedEmail,
      emailVerified: false,
      githubUserId: Number(`77${suffix}`),
    });
    expect(blockedIncoming.status).toBe('link_blocked_unverified_email');

    // Verified incoming OAuth claim + verified existing account -> safely links identity without duplicating profile
    const linked = await repo.resolveAndLinkIdentity({
      userId: ghVerifiedTarget,
      provider: 'supabase_github',
      providerUserId: `77${suffix}`,
      username: `gh_verified_${suffix}`,
      email: verifiedSharedEmail,
      emailVerified: true,
      githubUserId: Number(`77${suffix}`),
    });
    expect(linked.status).toBe('resolved');
    if (linked.status === 'resolved') {
      expect(linked.linkedExisting).toBe(true);
      expect(linked.profile.user_id).toBe(verifiedEmailUser);
    }

    expect(ghToken).toBeTruthy();
  });
});
