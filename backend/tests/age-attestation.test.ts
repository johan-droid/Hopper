import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import http from 'node:http';
import {
  generateSignedOAuthState,
  parseSignedOAuthState,
  verifySignedOAuthState,
  createSessionToken,
} from '../src/lib/github/user-auth.js';
import { createAuthRouter } from '../src/server/routes/auth.js';
import { errorHandlerMiddleware } from '../src/server/middleware/error-handler.js';

describe('Signed OAuth state age attestation', () => {
  it('verifies legacy 3-part state with ageVerified=false', () => {
    const state = generateSignedOAuthState('test-secret-123');
    expect(state.split('.')).toHaveLength(3);
    expect(parseSignedOAuthState(state, 600, 'test-secret-123')).toEqual({
      valid: true,
      ageVerified: false,
    });
    expect(verifySignedOAuthState(state, 600, 'test-secret-123')).toBe(true);
  });

  it('verifies attested 4-part state with ageVerified=true', () => {
    const state = generateSignedOAuthState('test-secret-123', { ageVerified: true });
    expect(state.split('.')).toHaveLength(4);
    expect(parseSignedOAuthState(state, 600, 'test-secret-123')).toEqual({
      valid: true,
      ageVerified: true,
    });
  });

  it('rejects tampered flag injection and unknown flags', () => {
    const legacy = generateSignedOAuthState('test-secret-123');
    const [nonce, ts, sig] = legacy.split('.');
    expect(parseSignedOAuthState(`${nonce}.${ts}.a1.${sig}`, 600, 'test-secret-123')).toEqual({
      valid: false,
      ageVerified: false,
    });
    expect(parseSignedOAuthState(`${nonce}.${ts}.a2.${sig}`, 600, 'test-secret-123')).toEqual({
      valid: false,
      ageVerified: false,
    });
  });
});

describe('POST /api/auth/age-attestation', () => {
  const userUuid = '00000000-0000-4000-8000-000000000099';
  const profileId = '00000000-0000-4000-8000-000000000088';
  const wsId = '00000000-0000-4000-8000-000000000077';
  const attestedDate = new Date('2026-12-20T12:00:00.000Z');

  async function withAuthServer(
    run: (baseUrl: string, mocks: { recordAgeAttestation: ReturnType<typeof vi.fn> }) => Promise<void>
  ) {
    const recordAgeAttestation = vi.fn().mockResolvedValue({
      id: profileId,
      user_id: userUuid,
      username: 'grace',
      age_attested_at: attestedDate,
    });
    const fakeProfileRepo = {
      findById: vi.fn().mockResolvedValue({
        id: profileId,
        user_id: userUuid,
        username: 'grace',
        role: 'developer',
        current_workspace_id: wsId,
        age_attested_at: null,
      }),
      findByUserId: vi.fn().mockResolvedValue({
        id: profileId,
        user_id: userUuid,
        username: 'grace',
        role: 'developer',
        current_workspace_id: wsId,
        age_attested_at: null,
      }),
      recordAgeAttestation,
    } as any;
    const fakeWsRepo = {} as any;
    const app = express();
    app.use(express.json());
    app.use('/api/auth', createAuthRouter(fakeProfileRepo, fakeWsRepo));
    app.use(errorHandlerMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    try {
      await run(`http://127.0.0.1:${port}`, { recordAgeAttestation });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('rejects unauthenticated requests with 401', async () => {
    await withAuthServer(async (baseUrl, { recordAgeAttestation }) => {
      const res = await fetch(`${baseUrl}/api/auth/age-attestation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      expect(res.status).toBe(401);
      expect(recordAgeAttestation).not.toHaveBeenCalled();
    });
  });

  it('rejects confirmed: false with 400 and persists confirmed: true', async () => {
    const token = createSessionToken(
      {
        id: 12345,
        login: 'grace',
        name: 'Grace Hopper',
        email: null,
        avatarUrl: 'https://github.com/grace.png',
        htmlUrl: 'https://github.com/grace',
      },
      userUuid,
      profileId,
      wsId
    );
    await withAuthServer(async (baseUrl, { recordAgeAttestation }) => {
      const bad = await fetch(`${baseUrl}/api/auth/age-attestation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirmed: false }),
      });
      expect(bad.status).toBe(400);
      expect(recordAgeAttestation).not.toHaveBeenCalled();

      const ok = await fetch(`${baseUrl}/api/auth/age-attestation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirmed: true }),
      });
      expect(ok.status).toBe(200);
      const data = (await ok.json()) as {
        success: boolean;
        ageAttested: boolean;
        ageAttestedAt: string;
      };
      expect(data.success).toBe(true);
      expect(data.ageAttested).toBe(true);
      expect(data.ageAttestedAt).toBe(attestedDate.toISOString());
      expect(recordAgeAttestation).toHaveBeenCalledWith(profileId);
    });
  });
});
