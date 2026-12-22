import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { api, ApiError, setUnauthorizedHandler } from '../../api/client';
import { queryKeys } from '../../api/hooks';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { ROUTES } from '../../lib/routes';
import { useUiStore } from '../../store/useAppStore';
import {
  clearMemoryAuthToken,
  purgeLegacyStoredAuthToken,
  setMemoryAuthToken,
} from './tokenStore';

let sessionQueryClient: QueryClient | null = null;

function clearSessionScopedState(queryClientOverride?: QueryClient | null): void {
  clearMemoryAuthToken();
  purgeLegacyStoredAuthToken();
  (queryClientOverride ?? sessionQueryClient)?.clear();
  useUiStore.getState().setSelectedWorkspaceId(null);
}

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous' | 'unconfigured';

export interface HopperUser {
  id: string;
  userId: string;
  login: string;
  email: string | null;
  name: string;
  avatar_url?: string;
  avatarUrl?: string;
  role?: string;
  currentWorkspaceId?: string;
  user_metadata?: Record<string, any>;
}

export interface HopperSession {
  access_token: string;
  token_type: string;
  user: HopperUser;
  expires_at?: number;
  ageAttested?: boolean;
}

interface SessionState {
  status: SessionStatus;
  session: HopperSession | null;
  user: HopperUser | null;
  pendingSignOutRetry: boolean;
  setSession: (session: HopperSession | null) => void;
  setAgeAttested: (attested: boolean) => void;
  setStatus: (status: SessionStatus) => void;
  setPendingSignOutRetry: (pending: boolean) => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  status: 'loading',
  session: null,
  user: null,
  pendingSignOutRetry: false,
  setSession: (session) =>
    set({
      session,
      user: session?.user ?? null,
      status: session ? 'authenticated' : 'anonymous',
    }),
  setAgeAttested: (ageAttested) =>
    set((state) => ({
      session: state.session ? { ...state.session, ageAttested } : null,
    })),
  setStatus: (status) => set({ status }),
  setPendingSignOutRetry: (pendingSignOutRetry) => set({ pendingSignOutRetry }),
}));

/**
 * Validates and sanitizes internal redirect URLs to prevent open-redirect vulnerabilities.
 */
export function sanitizeRedirectPath(candidate?: string | null): string {
  if (!candidate || typeof candidate !== 'string') {
    return ROUTES.overview;
  }
  const trimmed = candidate.trim();
  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    !trimmed.startsWith('/\\') &&
    !trimmed.includes(':') &&
    !trimmed.includes('\n') &&
    !trimmed.includes('\r')
  ) {
    return trimmed;
  }
  return ROUTES.overview;
}

/**
 * Parses JWT claims from a base64url encoded token.
 */
function parseJwtPayload(token: string): Record<string, any> | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

export function buildHopperSession(
  token: string,
  profileUser?: Record<string, any>,
  profileRecord?: Record<string, any> | null,
  currentWorkspaceId?: string | null
): HopperSession {
  const claims = parseJwtPayload(token) || {};
  const id =
    profileRecord?.id ||
    profileUser?.profile_id ||
    claims.profile_id ||
    profileUser?.id ||
    claims.sub ||
    claims.user_id ||
    'github-user';
  const userId = claims.sub || claims.user_id || profileUser?.id || id;
  const login = profileUser?.login || profileRecord?.username || claims.login || 'developer';
  const email = profileUser?.email || claims.email || (login ? `${login}@users.noreply.github.com` : null);
  const name = profileRecord?.full_name || profileUser?.name || claims.name || login;
  const avatarUrl =
    profileUser?.avatarUrl ||
    profileUser?.avatar_url ||
    profileRecord?.avatar_url ||
    claims.avatar_url ||
    `https://github.com/${login}.png`;
  const resolvedWorkspaceId =
    currentWorkspaceId ||
    profileRecord?.current_workspace_id ||
    claims.current_workspace_id ||
    profileUser?.current_workspace_id;

  const user: HopperUser = {
    id,
    userId,
    login,
    email,
    name,
    avatar_url: avatarUrl,
    avatarUrl,
    role: profileUser?.role || claims.role || 'authenticated',
    currentWorkspaceId: resolvedWorkspaceId,
    user_metadata: {
      user_name: login,
      name,
      avatar_url: avatarUrl,
      ...claims,
      ...profileUser,
    },
  };

  return {
    access_token: token,
    token_type: 'bearer',
    user,
    expires_at: claims.exp,
  };
}

/**
 * Updates the session store from a programmatic token response. The token is
 * held in memory only; browser persistence is the HttpOnly cookie.
 */
export function completeTokenSession(token: string, profileUser?: Record<string, any>): HopperSession {
  setMemoryAuthToken(token);
  purgeLegacyStoredAuthToken();
  const session = buildHopperSession(token, profileUser);
  useSessionStore.getState().setSession(session);
  return session;
}

/**
 * Re-reads the authoritative cookie session from the backend. Used after an
 * OAuth authorization-code exchange when the API response does not expose a
 * token to browser JavaScript.
 */
export async function completeCookieSession(): Promise<HopperSession | null> {
  purgeLegacyStoredAuthToken();
  const authSession = await api.getAuthSession();
  if (!authSession.authenticated || !authSession.user) {
    return null;
  }
  const resolvedWorkspaceId = authSession.currentWorkspaceId ?? authSession.currentWorkspace?.id ?? null;
  const session = buildHopperSession(
    'cookie-session',
    authSession.user,
    authSession.profile,
    resolvedWorkspaceId
  );
  if (typeof authSession.ageAttested === 'boolean') {
    session.ageAttested = authSession.ageAttested;
  }
  useSessionStore.getState().setSession(session);
  return session;
}

/**
 * Boots session state from the authoritative HttpOnly cookie session, with a
 * Supabase Auth fallback only when Supabase is explicitly configured. Retired
 * localStorage JWT state is ignored and purged.
 */
export function useSessionBootstrap(): void {
  const queryClient = useQueryClient();
  const setSession = useSessionStore((s) => s.setSession);

  useEffect(() => {
    // A 401 on any authenticated request transitions cleanly to signed-out
    // state once. The guard prevents redirect or retry loops.
    return setUnauthorizedHandler((error) => {
      const state = useSessionStore.getState();
      if (state.status !== 'authenticated') return;
      if (error.status !== 401) return;
      clearSessionScopedState(queryClient);
      useSessionStore.getState().setSession(null);
    });
  }, [queryClient]);

  useEffect(() => {
    let active = true;
    sessionQueryClient = queryClient;

    async function initializeSession() {
      purgeLegacyStoredAuthToken();

      // 1. Check for an OAuth authorization code in the URL.
      // A raw `?token=` is deliberately not accepted: a URL-supplied session
      // token is a session-fixation vector. The callback sets an HttpOnly cookie
      // and exchanges codes server-side; the JSON response carries no token.
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const callbackCode = urlParams.get('code');
        const callbackState = urlParams.get('state');
        const pathname = window.location.pathname;
        const isAuthRoute =
          pathname === ROUTES.login ||
          pathname === ROUTES.signup ||
          pathname === '/auth' ||
          pathname === '/login/callback';

        if (callbackCode && !isAuthRoute) {
          try {
            const callbackUrl = `/api/auth/github/callback?code=${encodeURIComponent(callbackCode)}${callbackState ? `&state=${encodeURIComponent(callbackState)}` : ''}`;
            const res = await fetch(callbackUrl, { headers: { Accept: 'application/json' } });
            if (res.ok) {
              urlParams.delete('code');
              urlParams.delete('state');
              urlParams.delete('iss');
              const cleanSearch = urlParams.toString() ? `?${urlParams.toString()}` : '';
              window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch}`);
            }
          } catch {
            // Let fallback or login page handle error
          }
        }
      }

      // 2. Authoritative check: verify session with backend via HttpOnly cookie.
      // Uses non-throwing `/api/auth/session` so anonymous public visitors do not trigger console 401s.
      try {
        const authSession = await api.getAuthSession();
        if (active && authSession.authenticated && authSession.user) {
          const resolvedWorkspaceId = authSession.currentWorkspaceId ?? authSession.currentWorkspace?.id ?? null;
          const hopperSession = buildHopperSession(
            'cookie-session',
            authSession.user,
            authSession.profile,
            resolvedWorkspaceId
          );
          if (typeof authSession.ageAttested === 'boolean') {
            hopperSession.ageAttested = authSession.ageAttested;
          }

          const previousUserId = useSessionStore.getState().user?.id;
          if (previousUserId && previousUserId !== hopperSession.user.id) {
            queryClient.clear();
          }

          // Seed React Query cache from /api/auth/session so WorkspaceProvider renders immediately without extra roundtrips
          if (authSession.workspaces && authSession.workspaces.length > 0) {
            queryClient.setQueryData(queryKeys.workspaces(hopperSession.user.id), {
              success: true,
              count: authSession.workspaces.length,
              workspaces: authSession.workspaces,
            });
          }
          if (authSession.profile) {
            queryClient.setQueryData(queryKeys.profile(hopperSession.user.id), {
              success: true,
              profile: authSession.profile,
            });
          }

          setSession(hopperSession);
          return;
        }
        clearMemoryAuthToken();
        purgeLegacyStoredAuthToken();
      } catch {
        // Never trust a client-cached token when server verification fails.
        clearMemoryAuthToken();
        purgeLegacyStoredAuthToken();
      }

      // 3. Fallback to Supabase if configured
      if (isSupabaseConfigured) {
        try {
          const { data } = await supabase.auth.getSession();
          if (active && data.session) {
            const sbUser = data.session.user;
            const hopperSession: HopperSession = {
              access_token: data.session.access_token,
              token_type: data.session.token_type,
              user: {
                id: sbUser.id,
                userId: sbUser.id,
                login: (sbUser.user_metadata?.user_name as string) || (sbUser.email?.split('@')[0] ?? 'developer'),
                email: sbUser.email ?? null,
                name: (sbUser.user_metadata?.full_name as string) || (sbUser.email?.split('@')[0] ?? 'Developer'),
                avatar_url: sbUser.user_metadata?.avatar_url as string | undefined,
                avatarUrl: sbUser.user_metadata?.avatar_url as string | undefined,
                user_metadata: sbUser.user_metadata,
              },
              expires_at: data.session.expires_at,
            };
            setMemoryAuthToken(data.session.access_token);
            setSession(hopperSession);
            return;
          }
        } catch {
          // Supabase session lookup failed
        }
      }

      // 4. Anonymous state (ready for GitHub login)
      if (active) {
        useSessionStore.getState().setStatus('anonymous');
      }
    }

    void initializeSession();

    // Setup Supabase auth change listener if configured
    let unsubscribeSupabase = () => {};
    if (isSupabaseConfigured) {
      const { data: subscription } = supabase.auth.onAuthStateChange((event, sbSession) => {
        if (!active) return;
        if (sbSession) {
          const sbUser = sbSession.user;
          setMemoryAuthToken(sbSession.access_token);
          setSession({
            access_token: sbSession.access_token,
            token_type: sbSession.token_type,
            user: {
              id: sbUser.id,
              userId: sbUser.id,
              login: (sbUser.user_metadata?.user_name as string) || (sbUser.email?.split('@')[0] ?? 'developer'),
              email: sbUser.email ?? null,
              name: (sbUser.user_metadata?.full_name as string) || (sbUser.email?.split('@')[0] ?? 'Developer'),
              avatar_url: sbUser.user_metadata?.avatar_url as string | undefined,
              avatarUrl: sbUser.user_metadata?.avatar_url as string | undefined,
              user_metadata: sbUser.user_metadata,
            },
            expires_at: sbSession.expires_at,
          });
        } else if (event === 'SIGNED_OUT') {
          clearSessionScopedState();
          setSession(null);
        }
      });
      unsubscribeSupabase = () => subscription.subscription.unsubscribe();
    }

    return () => {
      active = false;
      unsubscribeSupabase();
      if (sessionQueryClient === queryClient) sessionQueryClient = null;
    };
  }, [queryClient, setSession]);
}

export function useSession() {
  const session = useSessionStore((s) => s.session);
  const user = useSessionStore((s) => s.user);
  const status = useSessionStore((s) => s.status);
  const userId = user?.id ?? null;
  return { session, user, status, userId, isAuthenticated: status === 'authenticated' };
}

/**
 * Initiates authoritative GitHub OAuth flow via Hopper's native backend `/api/auth/github` gateway.
 * Requests minimal identity scopes (`read:user,user:email`); repository permissions remain separate.
 */
export async function initiateGitHubOAuth(
  redirectNext?: string,
  options?: { ageVerified?: boolean }
): Promise<void> {
  if (typeof window === 'undefined') return;
  const safeNext = sanitizeRedirectPath(redirectNext);
  const params = new URLSearchParams();
  if (safeNext !== ROUTES.overview) {
    params.set('redirect', safeNext);
  }
  if (options?.ageVerified) {
    params.set('ageVerified', 'true');
  }
  const query = params.toString();
  window.location.href = `/api/auth/github${query ? `?${query}` : ''}`;
}

/**
 * Development-only sign-in. Retired token/PAT login endpoints are not exposed
 * to production users.
 */
export async function signInWithDevAccount(login?: string): Promise<HopperSession> {
  if (process.env.NODE_ENV !== 'development') {
    throw new Error('Development sign-in is only available in local development.');
  }
  const response = await fetch('/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ login: login || 'johan-droid' }),
  });
  if (!response.ok) {
    throw new ApiError('Development sign-in failed.', response.status, 'dev_login_failed');
  }
  const result = (await response.json()) as {
    token: string;
    user: Record<string, any>;
  };
  setMemoryAuthToken(result.token);
  purgeLegacyStoredAuthToken();
  const session = buildHopperSession(result.token, result.user);
  useSessionStore.getState().setSession(session);
  return session;
}

/**
 * Enqueues asynchronous GitHub resource synchronization for the active workspace.
 */
export async function syncGitHub(payload?: { workspaceId?: string }) {
  return api.syncGitHub(payload);
}

export interface SignOutResult {
  /** False when the server could not confirm revocation (e.g. 503). */
  serverRevoked: boolean;
  pendingRetry: boolean;
  message?: string;
}

/**
 * Clears local session state immediately and reports whether server-side
 * revocation succeeded. On 503 SESSION_REVOCATION_UNAVAILABLE the login screen
 * shows a one-click Retry Sign Out action.
 */
export async function signOut(queryClient?: QueryClient): Promise<SignOutResult> {
  let serverRevoked = true;
  let message: string | undefined;

  try {
    const [, logoutOutcome] = await Promise.allSettled([
      isSupabaseConfigured ? supabase.auth.signOut() : Promise.resolve(),
      api.logout(),
    ]);
    if (logoutOutcome.status === 'rejected') {
      throw logoutOutcome.reason;
    }
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) {
      // The server already considers the session gone.
      serverRevoked = true;
    } else if (caught instanceof ApiError) {
      serverRevoked = false;
      message =
        caught.code === 'SESSION_REVOCATION_UNAVAILABLE'
          ? 'Local sign-out is complete, but Hopper could not confirm server-side session revocation.'
          : caught.message;
    } else {
      serverRevoked = false;
      message = 'Local sign-out is complete, but server-side session revocation could not be confirmed.';
    }
  } finally {
    // Always clear every session-scoped client artifact, even if logout fails.
    clearSessionScopedState(queryClient);
    useSessionStore.getState().setSession(null);
    useSessionStore.getState().setPendingSignOutRetry(!serverRevoked);
  }

  return { serverRevoked, pendingRetry: !serverRevoked, message };
}

export async function retrySignOut(queryClient?: QueryClient): Promise<SignOutResult> {
  return signOut(queryClient);
}
