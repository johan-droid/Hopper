import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  sanitizeRedirectPath,
  useSessionStore,
  initiateGitHubOAuth,
  buildHopperSession,
  completeTokenSession,
  signOut,
} from './useSession';
import { getMemoryAuthToken, setMemoryAuthToken } from './tokenStore';
import { useUiStore } from '../../store/useAppStore';
import { ROUTES } from '../../lib/routes';

describe('Auth Security & Session Management', () => {
  beforeEach(() => {
    useSessionStore.getState().setSession(null);
    useSessionStore.getState().setStatus('anonymous');
    vi.restoreAllMocks();
  });

  describe('sanitizeRedirectPath (Open Redirect Prevention)', () => {
    it('allows valid internal application paths', () => {
      expect(sanitizeRedirectPath('/app/overview')).toBe('/app/overview');
      expect(sanitizeRedirectPath('/app/settings/security')).toBe('/app/settings/security');
      expect(sanitizeRedirectPath('/diagnoses/d1efa1d8-defb')).toBe('/diagnoses/d1efa1d8-defb');
      expect(sanitizeRedirectPath('/app/repositories?filter=active')).toBe('/app/repositories?filter=active');
    });

    it('rejects protocol-relative and scheme-based external URLs', () => {
      expect(sanitizeRedirectPath('https://evil.com')).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('http://malicious.site/phishing')).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('//attacker.com/evil')).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('/\\attacker.com')).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('javascript:alert(1)')).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('data:text/html,malicious')).toBe(ROUTES.overview);
    });

    it('falls back to default overview for empty, whitespace, or invalid values', () => {
      expect(sanitizeRedirectPath(null)).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath(undefined)).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('')).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('   ')).toBe(ROUTES.overview);
      expect(sanitizeRedirectPath('/app/overview\nhttps://evil.com')).toBe(ROUTES.overview);
    });
  });

  describe('useSessionStore', () => {
    it('sets authenticated state with user details', () => {
      const mockUser = {
        id: 'usr_123',
        userId: 'usr_123',
        login: 'octocat',
        email: 'octocat@github.com',
        name: 'The Octocat',
      };

      const mockSession = {
        access_token: 'hopper_test_jwt',
        token_type: 'bearer',
        user: mockUser,
      };

      useSessionStore.getState().setSession(mockSession);

      const state = useSessionStore.getState();
      expect(state.status).toBe('authenticated');
      expect(state.session).toEqual(mockSession);
      expect(state.user?.login).toBe('octocat');
      expect(state.user?.email).toBe('octocat@github.com');
    });

    it('clears session when signing out', () => {
      useSessionStore.getState().setSession({
        access_token: 'test_token',
        token_type: 'bearer',
        user: {
          id: 'u1',
          userId: 'u1',
          login: 'dev',
          email: null,
          name: 'Developer',
        },
      });

      expect(useSessionStore.getState().status).toBe('authenticated');

      useSessionStore.getState().setSession(null);

      expect(useSessionStore.getState().status).toBe('anonymous');
      expect(useSessionStore.getState().session).toBeNull();
      expect(useSessionStore.getState().user).toBeNull();
    });
  });

  describe('initiateGitHubOAuth', () => {
    it('routes to /api/auth/github for authoritative GitHub authentication', async () => {
      const originalWindow = (globalThis as any).window;
      (globalThis as any).window = {
        location: { href: '', origin: 'http://localhost:5173' },
      };

      try {
        await initiateGitHubOAuth();
        expect((globalThis as any).window.location.href).toBe('/api/auth/github');
      } finally {
        if (originalWindow !== undefined) {
          (globalThis as any).window = originalWindow;
        } else {
          delete (globalThis as any).window;
        }
      }
    });
  });

  describe('buildHopperSession & completeTokenSession', () => {
    it('hydrates cookie-session from profile record and workspace id', () => {
      const session = buildHopperSession(
        'cookie-session',
        { id: 'uuid-sub', login: 'octocat', email: 'octocat@github.com' },
        {
          id: 'profile-123',
          username: 'octocat',
          full_name: 'The Octocat',
          avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
          current_workspace_id: 'ws-456',
        },
        'ws-456'
      );

      expect(session.access_token).toBe('cookie-session');
      expect(session.user.id).toBe('profile-123');
      expect(session.user.name).toBe('The Octocat');
      expect(session.user.currentWorkspaceId).toBe('ws-456');
    });

    it('keeps programmatic tokens in memory only and purges legacy localStorage tokens', () => {
      const originalWindow = (globalThis as any).window;
      const originalLocalStorage = (globalThis as any).localStorage;
      const store = new Map<string, string>([['hopper_auth_token', 'legacy-jwt']]);
      const storageMock = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      };
      (globalThis as any).window = { localStorage: storageMock };
      (globalThis as any).localStorage = storageMock;

      try {
        const session = completeTokenSession('jwt-abc', { login: 'octocat', profile_id: 'p-1' });
        expect(getMemoryAuthToken()).toBe('jwt-abc');
        expect(store.has('hopper_auth_token')).toBe(false);
        expect(session.user.id).toBe('p-1');
        expect(useSessionStore.getState().status).toBe('authenticated');
      } finally {
        if (originalWindow !== undefined) {
          (globalThis as any).window = originalWindow;
        } else {
          delete (globalThis as any).window;
        }
        if (originalLocalStorage !== undefined) {
          (globalThis as any).localStorage = originalLocalStorage;
        } else {
          delete (globalThis as any).localStorage;
        }
        setMemoryAuthToken(null);
      }
    });
  });

  describe('signOut isolation', () => {
    it('clears query cache, selected workspace, memory token and legacy storage', async () => {
      const originalWindow = (globalThis as any).window;
      const originalLocalStorage = (globalThis as any).localStorage;
      const store = new Map<string, string>([['hopper_auth_token', 'legacy-jwt']]);
      const storageMock = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      };
      (globalThis as any).window = { localStorage: storageMock };
      (globalThis as any).localStorage = storageMock;

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true, message: 'Logged out' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      vi.stubGlobal('fetch', fetchMock);

      try {
        setMemoryAuthToken('jwt-abc');
        useSessionStore.getState().setSession({
          access_token: 'jwt-abc',
          token_type: 'bearer',
          user: { id: 'u1', userId: 'u1', login: 'dev', email: null, name: 'Dev' },
        });
        useUiStore.getState().setSelectedWorkspaceId('ws-sensitive');
        const queryClient = new QueryClient();
        queryClient.setQueryData(['diagnoses', 'ws-sensitive'], [{ id: 'diag-1' }]);

        await signOut(queryClient);

        expect(queryClient.getQueryData(['diagnoses', 'ws-sensitive'])).toBeUndefined();
        expect(getMemoryAuthToken()).toBeNull();
        expect(store.has('hopper_auth_token')).toBe(false);
        expect(useUiStore.getState().selectedWorkspaceId).toBeNull();
        expect(useSessionStore.getState().status).toBe('anonymous');
      } finally {
        vi.unstubAllGlobals();
        if (originalWindow !== undefined) {
          (globalThis as any).window = originalWindow;
        } else {
          delete (globalThis as any).window;
        }
        if (originalLocalStorage !== undefined) {
          (globalThis as any).localStorage = originalLocalStorage;
        } else {
          delete (globalThis as any).localStorage;
        }
        useUiStore.getState().setSelectedWorkspaceId(null);
      }
    });
  });
});
