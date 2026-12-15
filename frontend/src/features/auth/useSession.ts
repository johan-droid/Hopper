import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { api } from '../../api/client';
import { queryKeys } from '../../api/hooks';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { buildSupabaseOAuthCallbackUrl } from '../../lib/supabase/redirect-allowlist';
import { ROUTES } from '../../lib/routes';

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
}

interface SessionState {
  status: SessionStatus;
  session: HopperSession | null;
  user: HopperUser | null;
  setSession: (session: HopperSession | null) => void;
  setStatus: (status: SessionStatus) => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  status: 'loading',
  session: null,
  user: null,
  setSession: (session) =>
    set({
      session,
      user: session?.user ?? null,
      status: session ? 'authenticated' : 'anonymous',
    }),
  setStatus: (status) => set({ status }),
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
 * Synchronously persists a Hopper JWT and updates the session store so route
 * guards immediately see `authenticated` without waiting for a re-bootstrap.
 */
export function completeTokenSession(token: string, profileUser?: Record<string, any>): HopperSession {
  if (typeof window !== 'undefined') {
    localStorage.setItem('hopper_auth_token', token);
  }
  const session = buildHopperSession(token, profileUser);
  useSessionStore.getState().setSession(session);
  return session;
}

/**
 * Boots session state from either:
 * 1. OAuth callback query parameter (?token=...)
 * 2. Stored Hopper JWT in localStorage
 * 3. Supabase Auth session fallback if configured
 */
export function useSessionBootstrap(): void {
  const queryClient = useQueryClient();
  const setSession = useSessionStore((s) => s.setSession);

  useEffect(() => {
    let active = true;

    async function initializeSession() {
      // 1. Check for an OAuth authorization code in the URL.
      // A raw `?token=` is deliberately not accepted: a URL-supplied session
      // token is a session-fixation vector. The callback already sets an
      // HttpOnly cookie and exchanges codes server-side.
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
              const data = await res.json();
              if (data.token) {
                localStorage.setItem('hopper_auth_token', data.token);
                urlParams.delete('code');
                urlParams.delete('state');
                urlParams.delete('iss');
                const cleanSearch = urlParams.toString() ? `?${urlParams.toString()}` : '';
                window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch}`);
              }
            }
          } catch {
            // Let fallback or login page handle error
          }
        }
      }

      // 2. Authoritative check: verify session with backend via HttpOnly cookie or stored token.
      // Uses non-throwing `/api/auth/session` so anonymous public visitors do not trigger console 401s.
      const storedToken = typeof window !== 'undefined' ? localStorage.getItem('hopper_auth_token') : null;
      try {
        const authSession = await api.getAuthSession();
        if (active && authSession.authenticated && authSession.user) {
          const resolvedWorkspaceId = authSession.currentWorkspaceId ?? authSession.currentWorkspace?.id ?? null;
          const hopperSession = buildHopperSession(
            storedToken || 'cookie-session',
            authSession.user,
            authSession.profile,
            resolvedWorkspaceId
          );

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
        if (storedToken && typeof window !== 'undefined') {
          localStorage.removeItem('hopper_auth_token');
        }
      } catch {
        // If server verification fails, clear any stale stored token unless still unexpired locally
        if (storedToken && typeof window !== 'undefined') {
          const claims = parseJwtPayload(storedToken);
          if (claims && claims.exp && claims.exp > Date.now() / 1000) {
            if (active) {
              setSession(buildHopperSession(storedToken));
              return;
            }
          }
          localStorage.removeItem('hopper_auth_token');
        }
      }

      // 3. Fallback to Supabase PKCE session if configured
      if (isSupabaseConfigured) {
        try {
          const { data } = await supabase.auth.getSession();
          if (active && data.session) {
            const syncRes = await fetch('/api/auth/supabase/sync', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${data.session.access_token}`,
                'Content-Type': 'application/json',
              },
            }).catch(() => null);

            if (syncRes && syncRes.status === 409) {
              await supabase.auth.signOut().catch(() => undefined);
              if (active) useSessionStore.getState().setStatus('anonymous');
              return;
            }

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
          queryClient.clear();
          setSession(null);
        }
      });
      unsubscribeSupabase = () => subscription.subscription.unsubscribe();
    }

    return () => {
      active = false;
      unsubscribeSupabase();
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
 * Initiates authoritative GitHub OAuth flow.
 * Uses native Supabase Auth GitHub OAuth (PKCE + identity-only `read:user user:email`)
 * when Supabase is configured, and falls back to Hopper's backend `/api/auth/github`
 * gateway in local unconfigured environments. Repository permissions stay separate.
 */
export async function initiateGitHubOAuth(redirectNext?: string): Promise<void> {
  if (typeof window === 'undefined') return;
  if (isSupabaseConfigured) {
    const redirectTo = buildSupabaseOAuthCallbackUrl(window.location.origin, redirectNext);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'github',
      options: {
        redirectTo,
        scopes: 'read:user user:email',
      },
    });
    if (error) {
      throw new Error(error.message || 'Unable to initiate GitHub OAuth with Supabase.');
    }
    if (data?.url && data.url !== window.location.href) {
      window.location.href = data.url;
    }
    return;
  }
  window.location.href = '/api/auth/github';
}

/**
 * Direct development sign-in without requiring manual tokens.
 * Provided for development environments, local debugging, and backwards compatibility.
 */
export async function signInWithDevAccount(login?: string): Promise<HopperSession> {
  const result = await api.loginDev(login);
  localStorage.setItem('hopper_auth_token', result.token);
  const session = buildHopperSession(result.token, result.user);
  useSessionStore.getState().setSession(session);
  return session;
}

/**
 * Direct token authentication (PAT / OAuth token).
 * Provided for CLI / programmatic / test authentication.
 */
export async function signInWithGitHubToken(token: string): Promise<HopperSession> {
  const result = await api.loginWithGitHubToken(token);
  localStorage.setItem('hopper_auth_token', result.token);
  const session = buildHopperSession(result.token, result.user);
  useSessionStore.getState().setSession(session);
  return session;
}

/**
 * Syncs user GitHub resources (organizations and repositories) into Hopper.
 */
export async function syncGitHub(payload?: { githubToken?: string; workspaceId?: string }) {
  return api.syncGitHub(payload);
}

export async function signOut(): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('hopper_auth_token');
  }
  if (isSupabaseConfigured) {
    await supabase.auth.signOut().catch(() => undefined);
  }
  await api.logout().catch(() => undefined);
  useSessionStore.getState().setSession(null);
}
