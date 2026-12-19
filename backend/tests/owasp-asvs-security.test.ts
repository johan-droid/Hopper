import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import http from 'node:http';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import { getDatabasePool } from '../src/db/client.js';
import { errorHandlerMiddleware } from '../src/server/middleware/error-handler.js';
import {
  assertSafeOutboundUrl,
  isPrivateOrReservedIp,
  SsrfValidationError,
} from '../src/lib/security/ssrf-guard.js';
import { GitHubApiClient } from '../src/lib/github/api-client.js';
import { clearLocalRevocationCache } from '../src/lib/security/session-revocation.js';

function createSessionJwt(sub: string, email: string, jti = crypto.randomUUID()) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      jti,
      sub,
      email,
      aud: 'authenticated',
      role: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', DEFAULT_DEV_JWT_SECRET)
    .update(`${h}.${p}`)
    .digest('base64url');
  return `${h}.${p}.${sig}`;
}

describe('OWASP ASVS 5.0.0 Level 2 Security Hardening Suite', () => {
  const suffix = Math.floor(Math.random() * 899999 + 100000).toString();
  const userSub = `a5000000-0000-4000-8000-${suffix}000001`;
  let server: http.Server;
  let baseUrl: string;
  const pool = getDatabasePool();

  beforeAll(async () => {
    clearLocalRevocationCache();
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
    await pool.query('DELETE FROM workspaces WHERE name LIKE $1', [`%ASVS-${suffix}%`]).catch(() => undefined);
    await pool.query('DELETE FROM hopper_revoked_tokens WHERE expires_at > NOW()').catch(() => undefined);
  });

  describe('V2/V3 Authentication, Session Revocation & OAuth Replay Defense', () => {
    it('revokes JWT session server-side on POST /api/auth/logout and rejects subsequent reuse with 401', async () => {
      const token = createSessionJwt(userSub, `asvs_${suffix}@example.com`);

      const okRes = await fetch(`${baseUrl}/api/user/profile`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(okRes.status).toBe(200);

      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(logoutRes.status).toBe(200);

      // Verify hash (not raw token) stored in hopper_revoked_tokens
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      const dbCheck = await pool.query('SELECT token_hash FROM hopper_revoked_tokens WHERE token_hash = $1', [hash]);
      expect(dbCheck.rows.length).toBe(1);
      expect(dbCheck.rows[0].token_hash).not.toBe(token);

      // Verify immediate rejection even though JWT signature & exp are still valid
      const reusedRes = await fetch(`${baseUrl}/api/user/profile`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(reusedRes.status).toBe(401);
      const reusedBody = (await reusedRes.json()) as any;
      expect(reusedBody.error?.message).toMatch(/revoked/i);

      // Verify GET /api/auth/session fails closed to authenticated:false for revoked & anonymous callers
      // with private no-store caching, while GET /api/auth/me stays strictly 401
      const anonSession = await fetch(`${baseUrl}/api/auth/session`);
      expect(anonSession.status).toBe(200);
      expect(anonSession.headers.get('cache-control')).toContain('no-store');
      expect(((await anonSession.json()) as any).authenticated).toBe(false);

      const revokedSession = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(revokedSession.status).toBe(200);
      expect(((await revokedSession.json()) as any).authenticated).toBe(false);

      const anonMe = await fetch(`${baseUrl}/api/auth/me`);
      expect(anonMe.status).toBe(401);
    });

    it('rejects tampered OAuth state and blocks single-use state replay', async () => {
      const startRes = await fetch(`${baseUrl}/api/auth/github?format=json`, {
        headers: { Accept: 'application/json' },
      });
      expect(startRes.status).toBe(200);
      const { state: validState } = (await startRes.json()) as { state: string };
      const stateCookie = (startRes.headers.get('set-cookie') || '').split(';')[0];
      expect(stateCookie).toContain('hopper_oauth_state=');

      // Missing browser-bound state cookie rejected even with a valid signature
      const noCookieRes = await fetch(
        `${baseUrl}/api/auth/github/callback?code=mock_code_1&state=${encodeURIComponent(validState)}&format=json`,
        { headers: { Accept: 'application/json' } }
      );
      expect(noCookieRes.status).toBe(401);

      // Tampered state rejected
      const tamperedRes = await fetch(
        `${baseUrl}/api/auth/github/callback?code=mock_code_1&state=${encodeURIComponent(validState + 'x')}&format=json`,
        { headers: { Accept: 'application/json', Cookie: stateCookie } }
      );
      expect(tamperedRes.status).toBe(401);

      // First valid callback succeeds
      const firstRes = await fetch(
        `${baseUrl}/api/auth/github/callback?code=mock_code_1&state=${encodeURIComponent(validState)}&format=json`,
        { headers: { Accept: 'application/json', Cookie: stateCookie } }
      );
      expect(firstRes.status).toBe(200);

      // Second replay of identical state rejected
      const replayRes = await fetch(
        `${baseUrl}/api/auth/github/callback?code=mock_code_2&state=${encodeURIComponent(validState)}&format=json`,
        { headers: { Accept: 'application/json', Cookie: stateCookie } }
      );
      expect(replayRes.status).toBe(401);
      const replayJson = (await replayRes.json()) as any;
      expect(replayJson.error?.message).toMatch(/consumed/i);
    });

    it('enforces per-IP authentication rate limiting (HTTP 429) on brute-force attempts', async () => {
      let saw429 = false;
      for (let i = 0; i < 25; i++) {
        const res = await fetch(`${baseUrl}/api/auth/dev-login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-enforce-rate-limit': 'true',
            'x-forwarded-for': `203.0.113.${Number(suffix.slice(0, 2)) + 10}`,
          },
          body: JSON.stringify({ login: `brute_${suffix}` }),
        });
        if (res.status === 429) {
          saw429 = true;
          break;
        }
      }
      expect(saw429).toBe(true);
    });
  });

  describe('V4/V13 CSRF Origin Protection & Strict Input Validation', () => {
    it('blocks cross-origin cookie-authenticated mutations while allowing same-origin and Bearer clients', async () => {
      const token = createSessionJwt(userSub, `csrf_${suffix}@example.com`);

      // Cross-origin cookie mutation rejected with 403 CSRF_ORIGIN_MISMATCH
      const evilRes = await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `hopper_session=${token}`,
          Origin: 'https://evil-attacker.example',
        },
        body: JSON.stringify({ name: `Evil WS ASVS-${suffix}` }),
      });
      expect(evilRes.status).toBe(403);
      const evilBody = (await evilRes.json()) as any;
      expect(evilBody.error?.code).toBe('CSRF_ORIGIN_MISMATCH');

      // Same-origin (localhost) cookie mutation succeeds cleanly
      const goodRes = await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `hopper_session=${token}`,
          Origin: 'http://127.0.0.1:5173',
        },
        body: JSON.stringify({ name: `Good Cookie WS ASVS-${suffix}` }),
      });
      expect(goodRes.status).toBe(201);
    });

    it('rejects mass assignment fields and strips prototype pollution keys cleanly', async () => {
      const token = createSessionJwt(userSub, `mass_${suffix}@example.com`);

      // Extra unrecognized field rejected by strict Zod schema
      const massRes = await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: `Mass WS ASVS-${suffix}`,
          ownerId: '00000000-0000-0000-0000-000000000999',
          isAdminOverride: true,
        }),
      });
      expect(massRes.status).toBe(400);

      // Raw __proto__ / constructor keys stripped before processing
      const protoRes = await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: '{"name":"Proto Safe ASVS-' + suffix + '","__proto__":{"polluted":true}}',
      });
      expect(protoRes.status).toBe(201);
      expect(({} as any).polluted).toBeUndefined();
    });

    it('safely parameterizes SQL injection payloads without affecting schema or leaking SQL errors', async () => {
      const token = createSessionJwt(userSub, `sqli_${suffix}@example.com`);

      const sqliRes = await fetch(
        `${baseUrl}/api/organizations?workspaceId=${encodeURIComponent("1'; DROP TABLE workspaces; --")}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      expect(sqliRes.status).toBe(400);

      const sigSqliRes = await fetch(
        `${baseUrl}/api/signatures/${encodeURIComponent("' OR '1'='1")}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      expect(sigSqliRes.status).toBe(404);

      const intact = await pool.query('SELECT COUNT(*)::int AS c FROM workspaces');
      expect(intact.rows[0].c).toBeGreaterThanOrEqual(0);
    });
  });

  describe('V12/V13 SSRF Guard & External Redirect Containment', () => {
    it('blocks private IPv4, IPv6, cloud metadata, numeric/hex IP literals, and non-HTTPS schemes', async () => {
      expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
      expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
      expect(isPrivateOrReservedIp('10.20.30.40')).toBe(true);
      expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true);
      expect(isPrivateOrReservedIp('192.168.1.50')).toBe(true);
      expect(isPrivateOrReservedIp('100.64.0.1')).toBe(true);
      expect(isPrivateOrReservedIp('::1')).toBe(true);
      expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
      expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
      expect(isPrivateOrReservedIp('::ffff:169.254.169.254')).toBe(true);
      expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);

      const blockedUrls = [
        'http://169.254.169.254/latest/meta-data/',
        'https://169.254.169.254/latest/meta-data/',
        'https://metadata.google.internal/computeMetadata/v1/',
        'https://localhost/admin',
        'https://2130706433/',
        'https://0x7f000001/',
        'https://[::1]/secret',
        'https://[::ffff:169.254.169.254]/latest',
        'https://user:pass@hooks.slack.com/services/T0/B0/X',
      ];

      for (const candidate of blockedUrls) {
        await expect(
          assertSafeOutboundUrl(candidate, { skipDnsLookup: true })
        ).rejects.toThrow(SsrfValidationError);
      }

      await expect(
        assertSafeOutboundUrl('https://evil.example.com/webhook', {
          allowedHosts: ['hooks.slack.com'],
          skipDnsLookup: true,
        })
      ).rejects.toThrow(SsrfValidationError);

      await expect(
        assertSafeOutboundUrl('https://hooks.slack.com/services/T0/B0/XYZ', {
          allowedHosts: ['hooks.slack.com'],
          skipDnsLookup: true,
        })
      ).resolves.toBeInstanceOf(URL);
    });

    it('blocks GitHubApiClient redirects to cloud metadata IPs even with valid HTTPS source host', async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (async () =>
        new Response(null, {
          status: 302,
          headers: { Location: 'http://169.254.169.254/latest/meta-data/iam/security-credentials/' },
        })) as any;

      try {
        const client = new GitHubApiClient();
        await expect(
          client.request('https://api.github.com/repos/org/repo/actions/logs', {
            skipRateLimit: true,
          })
        ).rejects.toThrow(SsrfValidationError);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe('V14 Production Security Headers & Error Redaction', () => {
    it('enforces restrictive CSP, Permissions-Policy, X-Frame-Options, and nosniff on API responses', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('permissions-policy')).toContain('camera=()');
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(res.headers.get('x-powered-by')).toBeNull();
    });

    it('sanitizes 5xx error messages and omits stack traces in NODE_ENV=production', () => {
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        let statusOut = 0;
        let jsonOut: any = null;
        const mockRes: any = {
          getHeader: () => 'req-sec-123',
          status(code: number) {
            statusOut = code;
            return this;
          },
          json(body: any) {
            jsonOut = body;
            return this;
          },
        };
        const mockReq: any = { headers: {}, path: '/api/secret', method: 'GET' };
        const consoleErrSpy = console.error;
        console.error = () => undefined;
        try {
          errorHandlerMiddleware(
            new Error('SELECT * FROM organizations WHERE stripe_customer_id = cus_secret'),
            mockReq,
            mockRes,
            () => undefined
          );
        } finally {
          console.error = consoleErrSpy;
        }

        expect(statusOut).toBe(500);
        expect(jsonOut.error.message).toBe('An unexpected internal error occurred');
        expect(jsonOut.error.stack).toBeUndefined();
        expect(JSON.stringify(jsonOut)).not.toContain('stripe_customer_id');
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });
  });
});
