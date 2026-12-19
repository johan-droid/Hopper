import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { retrySignOut, signOut, useSessionStore } from './useSession';
import { getMemoryAuthToken, setMemoryAuthToken } from './tokenStore';
import { describeAuthError } from './auth-errors';

const session = {
  access_token: 'jwt-abc',
  token_type: 'bearer',
  user: { id: 'u1', userId: 'u1', login: 'dev', email: null, name: 'Dev' },
};

describe('Logout 503 partial-failure UX', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    useSessionStore.getState().setSession(null);
    useSessionStore.getState().setPendingSignOutRetry(false);
    setMemoryAuthToken(null);
  });

  it('clears local auth immediately and flags retry when revocation returns 503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: false,
            error: {
              code: 'SESSION_REVOCATION_UNAVAILABLE',
              message: 'Session logout could not be completed. Please retry shortly.',
            },
            requestId: 'logout-req-1',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    setMemoryAuthToken('jwt-abc');
    useSessionStore.getState().setSession(session);
    const queryClient = new QueryClient();
    queryClient.setQueryData(['diagnoses', 'ws-1'], [{ id: 'd1' }]);

    const result = await signOut(queryClient);

    expect(result).toMatchObject({ serverRevoked: false, pendingRetry: true });
    expect(getMemoryAuthToken()).toBeNull();
    expect(queryClient.getQueryData(['diagnoses', 'ws-1'])).toBeUndefined();
    expect(useSessionStore.getState().status).toBe('anonymous');
    expect(useSessionStore.getState().pendingSignOutRetry).toBe(true);
  });

  it('clears the retry flag after a successful Retry Sign Out', async () => {
    useSessionStore.getState().setPendingSignOutRetry(true);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true, message: 'Logged out' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    const result = await retrySignOut();

    expect(result.serverRevoked).toBe(true);
    expect(useSessionStore.getState().pendingSignOutRetry).toBe(false);
  });

  it('gives recovery guidance for OAuth identity conflicts and unverified email', () => {
    expect(describeAuthError({ status: 409, code: 'ACCOUNT_IDENTITY_CONFLICT' })).toMatch(
      /already linked to a different Hopper account/i
    );
    expect(describeAuthError({ code: 'ACCOUNT_LINK_UNVERIFIED_EMAIL' })).toMatch(
      /verify your email on GitHub/i
    );
    expect(describeAuthError({ code: 'SESSION_REVOCATION_UNAVAILABLE' })).toMatch(
      /Retry sign out/i
    );
  });
});
