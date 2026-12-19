import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { createServer } from '../src/server/index.js';
import {
  verifyJwtToken,
  extractAuthToken,
  optionalAuth,
  requireAuth,
  DEFAULT_DEV_JWT_SECRET,
} from '../src/server/middleware/auth.js';
import { UserProfileRepository } from '../src/db/repositories/user-profile.repository.js';
import { query } from '../src/db/client.js';

/**
 * Auth gap coverage: JWT verification edge cases (algorithm confusion,
 * malformed segments, temporal claims, audience/issuer), cookie extraction,
 * optionalAuth, and the HTTP branches of /api/auth that the happy-path
 * journey tests never reach (logout, callback validation, dev-login guards,
 * workspace fallback in /me).
 */

const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();

const b64url = (value: object | string) =>
  Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

const signHs256 = (header: object, payload: object | string, secret = DEFAULT_DEV_JWT_SECRET) => {
  const input = `${b64url(header)}.${b64url(payload)}`;
  const sig = crypto.createHmac('sha256', secret).update(input).digest('base64url');
  return `${input}.${sig}`;
};

describe('verifyJwtToken edge cases', () => {
  const basePayload = {
    sub: `00000000-0000-4000-8000-${runSuffix}000000`,
    aud: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };

  it('rejects a header without an alg parameter', () => {
    const token = `${b64url({ typ: 'JWT' })}.${b64url(basePayload)}.AAAA`;
    expect(() => verifyJwtToken(token)).toThrow(/missing required "alg"/);
  });

  it('rejects RS256 when no public key is configured', () => {
    const original = process.env.SUPABASE_JWT_PUBLIC_KEY;
    delete process.env.SUPABASE_JWT_PUBLIC_KEY;
    try {
      const token = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(basePayload)}.AAAA`;
      expect(() => verifyJwtToken(token)).toThrow(/Public key for RS256 is not configured/);
    } finally {
      if (original !== undefined) process.env.SUPABASE_JWT_PUBLIC_KEY = original;
    }
  });

  it('rejects an RS256 token whose signature does not verify', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const input = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(basePayload)}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(input);
    const goodSig = signer.sign(privateKey);
    const tampered = Buffer.from(goodSig);
    tampered[tampered.length - 1] ^= 0xff;

    expect(() =>
      verifyJwtToken(`${input}.${tampered.toString('base64url')}`, {
        publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      })
    ).toThrow(/Invalid RS256 signature/);
  });

  it('rejects a payload segment that is not valid JSON', () => {
    const token = signHs256({ alg: 'HS256', typ: 'JWT' }, 'this-is-not-json');
    expect(() => verifyJwtToken(token)).toThrow(/Malformed JWT payload/);
  });

  it('rejects a token whose nbf is in the future', () => {
    const token = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { ...basePayload, nbf: Math.floor(Date.now() / 1000) + 600 }
    );
    expect(() => verifyJwtToken(token)).toThrow(/not active yet/);
  });

  it('accepts an array audience containing the expected value', () => {
    const token = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { ...basePayload, aud: ['some-other-aud', 'authenticated'] }
    );
    expect(verifyJwtToken(token).sub).toBe(basePayload.sub);
  });

  it('rejects an unknown issuer', () => {
    const token = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { ...basePayload, iss: 'https://evil.example' }
    );
    expect(() => verifyJwtToken(token)).toThrow(/Invalid token issuer/);
  });
});

describe('extractAuthToken', () => {
  it('reads the token from parsed cookies', () => {
    const req = { headers: {}, cookies: { hopper_session: 'cookie-token' } } as unknown as Request;
    expect(extractAuthToken(req)).toBe('cookie-token');
  });

  it('parses and URL-decodes the token from a raw Cookie header', () => {
    const req = {
      headers: { cookie: `other=1; hopper_session=${encodeURIComponent('a.b.c')}; tail=2` },
    } as unknown as Request;
    expect(extractAuthToken(req)).toBe('a.b.c');
  });

  it('returns null when no credentials are present', () => {
    expect(extractAuthToken({ headers: {} } as unknown as Request)).toBeNull();
  });
});

describe('optionalAuth middleware', () => {
  const run = async (req: Partial<Request>) => {
    const next = vi.fn() as unknown as NextFunction;
    const res = {} as Response;
    await optionalAuth()(req as Request, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    return req;
  };

  it('attaches the user for a valid token', async () => {
    const optSub = `00000000-0000-4000-8000-${runSuffix}000090`;
    const token = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { sub: optSub, aud: 'authenticated', email: 'opt@example.com', exp: Math.floor(Date.now() / 1000) + 3600 }
    );
    const req = await run({ headers: { authorization: `Bearer ${token}` } } as Partial<Request>);
    expect(req.user?.id).toBe(optSub);
    expect(req.user?.login).toBe('opt');
  });

  it('ignores an invalid token instead of failing the request', async () => {
    const req = await run({ headers: { authorization: 'Bearer not.a.jwt' } } as Partial<Request>);
    expect(req.user).toBeUndefined();
  });

  it('passes through when no token is present', async () => {
    const req = await run({ headers: {} } as Partial<Request>);
    expect(req.user).toBeUndefined();
  });
});

describe('requireAuth profile auto-initialization', () => {
  it('creates a profile for a first-seen identity', async () => {
    const freshSub = `00000000-0000-4000-8000-${runSuffix}000099`;
    const token = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { sub: freshSub, aud: 'authenticated', email: `fresh_${runSuffix}@example.com`, exp: Math.floor(Date.now() / 1000) + 3600 }
    );

    const req = { headers: { authorization: `Bearer ${token}` } } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn() as unknown as NextFunction;

    await requireAuth()(req, res, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.userProfileId).toBeDefined();

    const profile = await new UserProfileRepository().findByUserId(freshSub);
    expect(profile?.id).toBe(req.userProfileId);
  });
});

describe('Auth HTTP branches (/api/auth)', () => {
  let server: any;
  let port: number;
  const api = (path: string) => `http://127.0.0.1:${port}/api/auth${path}`;

  const devProfileUserId = `dev-login-profile-${runSuffix}`; // replaced in beforeAll
  let devUserId: string;
  let originalWorkspaceId: string | null;
  let originalNodeEnv: string | undefined;
  let originalCoordinationBackend: string | undefined;

  beforeAll(async () => {
    originalNodeEnv = process.env.NODE_ENV;
    originalCoordinationBackend = process.env.COORDINATION_BACKEND;
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;

    // Resolve the deterministic dev-login profile for workspace manipulation.
    const res = await fetch(api('/dev-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: `probe_${runSuffix}` }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { profile: { id: string; user_id: string; current_workspace_id: string | null } };
    devUserId = data.profile.user_id;
    originalWorkspaceId = data.profile.current_workspace_id;
    expect(devUserId).toBeTruthy();
    void devProfileUserId;
  });

  afterAll(async () => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalCoordinationBackend === undefined) delete process.env.COORDINATION_BACKEND;
    else process.env.COORDINATION_BACKEND = originalCoordinationBackend;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  afterEach(async () => {
    // Restore the dev profile's active workspace and NODE_ENV after branch tests.
    if (devUserId && originalWorkspaceId !== undefined) {
      await query('UPDATE user_profiles SET current_workspace_id = $1 WHERE user_id = $2', [
        originalWorkspaceId,
        devUserId,
      ]);
    }
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalCoordinationBackend === undefined) delete process.env.COORDINATION_BACKEND;
    else process.env.COORDINATION_BACKEND = originalCoordinationBackend;
  });

  it('GET /github?format=json returns the OAuth URL as JSON', async () => {
    const res = await fetch(api('/github?format=json'));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { url: string; state: string };
    expect(data.url).toContain('github.com');
    expect(data.state).toBeTruthy();
  });

  it('GET /github/callback without a code redirects to the frontend login page', async () => {
    const res = await fetch(api('/github/callback'), { redirect: 'manual' });
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('/login?error=BAD_REQUEST');
    expect(location).toContain('Missing%20GitHub%20authorization%20code');
  });

  it('GET /github/callback without a code returns JSON when the client asks for JSON', async () => {
    const res = await fetch(api('/github/callback'), {
      headers: { Accept: 'application/json' },
    });
    expect(res.status).toBe(400);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/Missing GitHub authorization code/);
  });

  it('POST /logout clears the session cookie and reports success', async () => {
    const res = await fetch(api('/logout'), { method: 'POST' });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { success: boolean; message: string };
    expect(data.success).toBe(true);
    expect(res.headers.get('set-cookie')).toMatch(/hopper_session=;/);
  });

  it('POST /dev-login is forbidden when NODE_ENV is production', async () => {
    process.env.NODE_ENV = 'production';
    const res = await fetch(api('/dev-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: 'blocked' }),
    });
    expect(res.status).toBe(403);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/Development authentication is disabled/);
  });

  it('POST /dev-login re-resolves the active workspace when none is selected', async () => {
    await query('UPDATE user_profiles SET current_workspace_id = NULL WHERE user_id = $1', [devUserId]);

    const res = await fetch(api('/dev-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: `probe_${runSuffix}` }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { workspaceId: string; sync: { organizationsSynced: number } };
    expect(data.workspaceId).toBeTruthy();
    expect(typeof data.sync.organizationsSynced).toBe('number');
  });

  it('GET /github without a JSON preference redirects to the GitHub OAuth page', async () => {
    const res = await fetch(api('/github'), { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('github.com');
  });

  it('GET /github/callback rejects a tampered state parameter in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.COORDINATION_BACKEND = 'postgres';
    const res = await fetch(api('/github/callback?code=mock_tampered&state=deadbeef'), {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
    });
    expect(res.status).toBe(401);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/OAuth state/);
  });

  it('GET /github/callback consumes a cached state and completes the flow', async () => {
    const start = await fetch(api('/github?format=json'));
    const { state } = (await start.json()) as { state: string };
    expect(state).toBeTruthy();

    // Clear the active workspace so the callback re-resolves it (branch coverage).
    await query('UPDATE user_profiles SET current_workspace_id = NULL WHERE user_id = $1', [devUserId]);

    const res = await fetch(api(`/github/callback?code=mock_stateful&state=${state}`), {
      redirect: 'manual',
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBeTruthy();
  });

  it('POST /github/token is retired in production without the internal service key', async () => {
    process.env.NODE_ENV = 'production';
    const res = await fetch(api('/github/token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'placeholder-github-token:retired-login' }),
    });
    expect(res.status).toBe(403);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/Personal Access Token login is retired/);
  });

  it('POST /github/token re-resolves the active workspace when none is selected', async () => {
    await query('UPDATE user_profiles SET current_workspace_id = NULL WHERE user_id = $1', [devUserId]);

    const res = await fetch(api('/github/token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'placeholder-github-token:workspace-probe' }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { workspaceId: string };
    expect(data.workspaceId).toBeTruthy();
  });

  it('GET /me rejects a non-UUID subject at the JWT verification boundary', async () => {
    const badToken = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { sub: 'not-a-valid-uuid', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 }
    );
    const res = await fetch(api('/me'), { headers: { Authorization: `Bearer ${badToken}` } });
    expect(res.status).toBe(401);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/valid user identity/i);
  });

  it('POST /sync rejects a non-UUID subject at the JWT verification boundary', async () => {
    const badToken = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { sub: 'not-a-valid-uuid', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 }
    );
    const res = await fetch(api('/sync'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${badToken}` },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(401);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/valid user identity/i);
  });

  it('POST /sync surfaces a sync failure through the error handler', async () => {
    const login = await fetch(api('/dev-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: `probe_${runSuffix}` }),
    });
    const { token } = (await login.json()) as { token: string };

    const res = await fetch(api('/sync'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ workspaceId: '00000000-0000-4000-8000-000000000099' }),
    });
    // Non-existent workspaceId is rejected with 404 via the ApiError handler
    expect(res.status).toBe(404);
    const data = (await res.json()) as { error: { message: string } };
    expect(data.error.message).toMatch(/not found/i);
  });

  it('GET /me falls back to the first workspace when no workspace is selected', async () => {
    await query('UPDATE user_profiles SET current_workspace_id = NULL WHERE user_id = $1', [devUserId]);

    const login = await fetch(api('/dev-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: `probe_${runSuffix}` }),
    });
    const { token } = (await login.json()) as { token: string };

    // dev-login re-selects a workspace; clear it again so /me reads a null preference.
    await query('UPDATE user_profiles SET current_workspace_id = NULL WHERE user_id = $1', [devUserId]);

    const res = await fetch(api('/me'), { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      currentWorkspaceId: string | null;
      currentWorkspace: { id: string } | null;
      workspaces: { id: string }[];
    };
    expect(data.workspaces.length).toBeGreaterThan(0);
    expect(data.currentWorkspaceId).toBe(data.workspaces[0].id);
    expect(data.currentWorkspace?.id).toBe(data.workspaces[0].id);
  });

  it('GET /me repairs a preferred workspace outside the membership list', async () => {
    // A second identity creates its own workspace (foreign to the dev profile).
    const otherSub = `00000000-0000-4000-8000-${runSuffix}000098`;
    const otherToken = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { sub: otherSub, aud: 'authenticated', email: `other_${runSuffix}@example.com`, exp: Math.floor(Date.now() / 1000) + 3600 }
    );
    const wsRes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${otherToken}`,
      },
      body: JSON.stringify({ name: `Foreign WS ${runSuffix}`, type: 'personal', isPublic: false }),
    });
    expect(wsRes.status).toBe(201);
    const { workspace } = (await wsRes.json()) as { workspace: { id: string } };

    // Point the dev profile at that workspace: it exists (FK satisfied) but is
    // not in the dev profile's membership list, so /me must repair the preference
    // instead of exposing another tenant's workspace.
    await query('UPDATE user_profiles SET current_workspace_id = $1 WHERE user_id = $2', [
      workspace.id,
      devUserId,
    ]);

    const login = await fetch(api('/dev-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: `probe_${runSuffix}` }),
    });
    const { token } = (await login.json()) as { token: string };

    await query('UPDATE user_profiles SET current_workspace_id = $1 WHERE user_id = $2', [
      workspace.id,
      devUserId,
    ]);

    const res = await fetch(api('/me'), { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      currentWorkspaceId: string | null;
      currentWorkspace: { id: string } | null;
      workspaces: { id: string }[];
      profile: { current_workspace_id: string | null };
    };
    expect(data.workspaces.some((w) => w.id === workspace.id)).toBe(false);
    expect(data.currentWorkspace?.id).not.toBe(workspace.id);
    expect(data.currentWorkspaceId).toBe(data.currentWorkspace?.id);
    expect(data.workspaces.some((w) => w.id === data.currentWorkspaceId)).toBe(true);
    expect(data.profile.current_workspace_id).toBe(data.currentWorkspaceId);
  });

  it('GET /me bootstraps an idempotent personal workspace for an identity with no workspaces', async () => {
    const freshSub = `00000000-0000-4000-8000-${runSuffix}000097`;
    const freshToken = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { sub: freshSub, aud: 'authenticated', email: `lonely_${runSuffix}@example.com`, exp: Math.floor(Date.now() / 1000) + 3600 }
    );

    const res = await fetch(api('/me'), { headers: { Authorization: `Bearer ${freshToken}` } });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      currentWorkspaceId: string | null;
      currentWorkspace: { id: string } | null;
      workspaces: { id: string }[];
      profile: { current_workspace_id: string | null };
    };
    expect(data.workspaces).toHaveLength(1);
    expect(data.profile.current_workspace_id).toBe(data.workspaces[0].id);
    expect(data.currentWorkspace?.id).toBe(data.workspaces[0].id);
    expect(data.currentWorkspaceId).toBe(data.workspaces[0].id);

    const again = await fetch(api('/me'), { headers: { Authorization: `Bearer ${freshToken}` } });
    expect(again.status).toBe(200);
    const againData = (await again.json()) as { workspaces: { id: string }[]; currentWorkspaceId: string };
    expect(againData.workspaces).toHaveLength(1);
    expect(againData.currentWorkspaceId).toBe(data.currentWorkspaceId);
  });

  it('bootstraps exactly one personal workspace under concurrent first requests', async () => {
    const freshSub = `00000000-0000-4000-8000-${runSuffix}000096`;
    const freshToken = signHs256(
      { alg: 'HS256', typ: 'JWT' },
      { sub: freshSub, aud: 'authenticated', email: `concurrent_${runSuffix}@example.com`, exp: Math.floor(Date.now() / 1000) + 3600 }
    );

    const [first, second] = await Promise.all([
      fetch(api('/me'), { headers: { Authorization: `Bearer ${freshToken}` } }),
      fetch(api('/me'), { headers: { Authorization: `Bearer ${freshToken}` } }),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const [firstData, secondData] = (await Promise.all([first.json(), second.json()])) as Array<{
      currentWorkspaceId: string;
      workspaces: { id: string }[];
    }>;
    expect(firstData.workspaces).toHaveLength(1);
    expect(secondData.workspaces).toHaveLength(1);
    expect(firstData.currentWorkspaceId).toBe(secondData.currentWorkspaceId);
  });
});
