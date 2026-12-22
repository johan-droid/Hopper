/**
 * GitHub User Authentication & OAuth Management.
 * Handles GitHub OAuth Web Application Flow, Personal Access Token (PAT) validation,
 * and Hopper session token (JWT) minting with authoritative GitHub identity claims.
 */

import crypto from 'node:crypto';
import { DEFAULT_DEV_JWT_SECRET } from '../../server/middleware/auth.js';
import { defaultGitHubApiClient } from './api-client.js';
import { scrubSecrets } from '../parser/secret-scrubber.js';

export interface GitHubUserProfile {
  id: number;
  login: string;
  name: string;
  email: string | null;
  emailVerified?: boolean;
  avatarUrl: string;
  htmlUrl: string;
  company?: string | null;
  location?: string | null;
}

/**
 * Generates a deterministic, valid RFC 4122 v4/v5 format UUID for a GitHub numerical user ID.
 */
export function githubIdToUuid(githubId: number | string): string {
  const hash = crypto.createHash('sha256').update(`github:user:${githubId}`).digest('hex');
  const p1 = hash.slice(0, 8);
  const p2 = hash.slice(8, 12);
  const p3 = `4${hash.slice(13, 16)}`;
  const p4 = `8${hash.slice(17, 20)}`;
  const p5 = hash.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

export const SYNTHETIC_GITHUB_TOKEN_PREFIX = 'placeholder-github-token:';
export const SYNTHETIC_GITHUB_USER_ID = 1029384;

export function createSyntheticGitHubToken(label: string): string {
  return `${SYNTHETIC_GITHUB_TOKEN_PREFIX}${label}`;
}

export function isSyntheticGitHubToken(token: string): boolean {
  return token.startsWith(SYNTHETIC_GITHUB_TOKEN_PREFIX);
}

export function getGitHubClientId(): string {
  const configured =
    process.env.GITHUB_CLIENT_ID || process.env.GITHUB_APP_CLIENT_ID;
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new Error('GITHUB_CLIENT_ID or GITHUB_APP_CLIENT_ID must be configured in production');
  }
  return configured || 'CHANGE_ME_GITHUB_OAUTH_CLIENT_ID';
}

export function getGitHubClientSecret(): string {
  return (
    process.env.GITHUB_CLIENT_SECRET ||
    process.env.GITHUB_APP_CLIENT_SECRET ||
    ''
  );
}

/**
 * Builds the GitHub OAuth authorization URL for user login.
 * Requests minimal identity scopes (read:user, user:email).
 * Repository permissions are granted separately via GitHub App installations.
 */
export function getGitHubOAuthUrl(state: string, redirectUri?: string): string {
  const clientId = getGitHubClientId();
  const base = 'https://github.com/login/oauth/authorize';
  const params = new URLSearchParams({
    client_id: clientId,
    scope: 'read:user,user:email',
    state,
  });

  if (redirectUri) {
    params.set('redirect_uri', redirectUri);
  }

  return `${base}?${params.toString()}`;
}

/**
 * Synthetic identities and tokens exist for tests and local development only.
 * Production must never accept them: a synthetic token would let any caller
 * complete the OAuth callback as the shared placeholder GitHub account.
 */
export function syntheticIdentityAllowed(): boolean {
  return process.env.NODE_ENV !== 'production';
}

/**
 * Exchanges a GitHub OAuth temporary code for an access token.
 */
export async function exchangeCodeForToken(
  code: string,
  redirectUri?: string
): Promise<{ accessToken: string; scope: string }> {
  // Test / local mock support (never in production).
  if (
    syntheticIdentityAllowed() &&
    (code.startsWith('mock_') || code.startsWith('test_') || process.env.NODE_ENV === 'test')
  ) {
    return {
      accessToken: createSyntheticGitHubToken(`oauth-${code}-${Date.now()}`),
      scope: 'read:user,user:email',
    };
  }

  const clientId = getGitHubClientId();
  const clientSecret = getGitHubClientSecret();

  if (!clientSecret) {
    throw new Error('GITHUB_CLIENT_SECRET is not configured on server');
  }

  const bodyParams: Record<string, string> = {
    client_id: clientId,
    client_secret: clientSecret,
    code,
  };

  if (redirectUri) {
    bodyParams.redirect_uri = redirectUri;
  }

  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Hopper-CI-Doctor/1.0',
    },
    body: JSON.stringify(bodyParams),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GitHub token exchange failed (${response.status}): ${scrubSecrets(errorText).slice(0, 200)}`);
  }

  const data = (await response.json()) as any;
  if (data.error) {
    throw new Error(`GitHub OAuth error: ${scrubSecrets(String(data.error_description || data.error)).slice(0, 200)}`);
  }
  if (typeof data.access_token !== 'string' || !data.access_token.trim()) {
    throw new Error('GitHub token exchange returned an empty access_token');
  }

  return {
    accessToken: data.access_token,
    scope: typeof data.scope === 'string' ? data.scope : '',
  };
}

/**
 * Fetches authoritative GitHub user identity and verified primary email.
 */
export async function fetchGitHubUser(accessToken: string): Promise<GitHubUserProfile> {
  // Deterministic synthetic profile for tests / local development only. The AI
  // provider configuration must never grant a placeholder identity: a user's
  // identity is decided by the GitHub credential, nothing else.
  if (isSyntheticGitHubToken(accessToken)) {
    if (!syntheticIdentityAllowed()) {
      throw new Error('Synthetic GitHub tokens are not permitted in production');
    }
    return {
      id: SYNTHETIC_GITHUB_USER_ID,
      login: 'johan-droid',
      name: 'Ashutosh Sahoo',
      email: 'sahooashutosh2022@gmail.com',
      emailVerified: true,
      avatarUrl: `https://avatars.githubusercontent.com/u/${SYNTHETIC_GITHUB_USER_ID}?v=4`,
      htmlUrl: 'https://github.com/johan-droid',
      company: 'Hopper Engineering',
      location: 'India',
    };
  }

  // Fetch profile and verified emails concurrently to cut OAuth login latency in half.
  // Authoritative email verification: only mark emailVerified=true when GitHub
  // explicitly confirms verified=true via /user/emails. Never trust unverified
  // addresses or fall back to an unverified emails[0] entry.
  const [userRes, emailRes] = await Promise.all([
    defaultGitHubApiClient.request<any>('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      skipRateLimit: true,
    }),
    defaultGitHubApiClient
      .request<Array<{ email: string; primary: boolean; verified: boolean }>>(
        'https://api.github.com/user/emails',
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          skipRateLimit: true,
        }
      )
      .catch(() => null),
  ]);

  const user = userRes.data;
  let primaryEmail: string | null = user?.email || null;
  let emailVerified = false;
  if (emailRes?.ok && Array.isArray(emailRes.data)) {
    const emails = emailRes.data;
    const verifiedPrimary = emails.find((e) => e.primary && e.verified);
    const anyVerified = verifiedPrimary || emails.find((e) => e.verified);
    if (anyVerified) {
      primaryEmail = anyVerified.email;
      emailVerified = true;
    } else if (!primaryEmail && emails.find((e) => e.primary)) {
      primaryEmail = emails.find((e) => e.primary)!.email;
    }
  }

  return {
    id: user.id,
    login: user.login,
    name: user.name || user.login,
    email: primaryEmail || null,
    emailVerified,
    avatarUrl: user.avatar_url || `https://github.com/${user.login}.png`,
    htmlUrl: user.html_url || `https://github.com/${user.login}`,
    company: user.company || null,
    location: user.location || null,
  };
}

/**
 * Validates any GitHub token (OAuth token or Personal Access Token) against GitHub.
 */
export async function verifyGitHubToken(token: string): Promise<GitHubUserProfile> {
  return fetchGitHubUser(token);
}

export interface SignedOAuthStateOptions {
  ageVerified?: boolean;
}

export interface ParsedOAuthState {
  valid: boolean;
  ageVerified: boolean;
}

/**
 * Generates a stateless, tamper-proof, timestamped OAuth state parameter.
 * Legacy format: `${nonce}.${timestamp}.${hmac}`
 * With age attestation: `${nonce}.${timestamp}.a1.${hmac}`
 * Valid across all serverless function instances without shared memory.
 */
function resolveOAuthStateSecret(secretOverride?: string): string {
  const configured = secretOverride || process.env.JWT_SECRET || process.env.SUPABASE_JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && (!configured || configured === DEFAULT_DEV_JWT_SECRET)) {
    throw new Error('JWT_SECRET or SUPABASE_JWT_SECRET must be explicitly configured for OAuth state signing in production');
  }
  return configured || DEFAULT_DEV_JWT_SECRET;
}

export function generateSignedOAuthState(
  secretOverride?: string,
  options?: SignedOAuthStateOptions
): string {
  const secret = resolveOAuthStateSecret(secretOverride);
  const nonce = crypto.randomBytes(16).toString('hex');
  const timestamp = Math.floor(Date.now() / 1000);
  const data = options?.ageVerified ? `${nonce}.${timestamp}.a1` : `${nonce}.${timestamp}`;
  const hmac = crypto.createHmac('sha256', secret).update(data).digest('hex');
  return `${data}.${hmac}`;
}

/**
 * Parses and verifies a stateless signed OAuth state parameter.
 * Enforces maximum age (10 minutes) and HMAC integrity via timingSafeEqual.
 */
export function parseSignedOAuthState(
  state: string,
  maxAgeSeconds = 600,
  secretOverride?: string
): ParsedOAuthState {
  if (!state || typeof state !== 'string') return { valid: false, ageVerified: false };
  const parts = state.split('.');
  if (parts.length !== 3 && parts.length !== 4) return { valid: false, ageVerified: false };

  const hasAgeFlag = parts.length === 4;
  if (hasAgeFlag && parts[2] !== 'a1') return { valid: false, ageVerified: false };

  const nonce = parts[0];
  const timestampStr = parts[1];
  const signature = hasAgeFlag ? parts[3] : parts[2];
  if (!/^\d+$/.test(timestampStr)) return { valid: false, ageVerified: false };
  const timestamp = Number(timestampStr);
  if (!Number.isSafeInteger(timestamp)) return { valid: false, ageVerified: false };

  const now = Math.floor(Date.now() / 1000);
  // Replay & expiry check (10 min max age, 30s clock drift into future)
  if (now - timestamp > maxAgeSeconds || timestamp > now + 30) {
    return { valid: false, ageVerified: false };
  }

  const secret = resolveOAuthStateSecret(secretOverride);
  const data = hasAgeFlag ? `${nonce}.${timestamp}.a1` : `${nonce}.${timestamp}`;
  const expectedHmac = crypto.createHmac('sha256', secret).update(data).digest('hex');

  const expectedBuffer = Buffer.from(expectedHmac, 'utf8');
  const signatureBuffer = Buffer.from(signature, 'utf8');

  if (expectedBuffer.length !== signatureBuffer.length) {
    return { valid: false, ageVerified: false };
  }

  const valid = crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
  return { valid, ageVerified: valid && hasAgeFlag };
}

/**
 * Verifies a stateless signed OAuth state parameter.
 * Enforces maximum age (10 minutes) and HMAC integrity via timingSafeEqual.
 */
export function verifySignedOAuthState(state: string, maxAgeSeconds = 600, secretOverride?: string): boolean {
  return parseSignedOAuthState(state, maxAgeSeconds, secretOverride).valid;
}

/**
 * Mints an authoritative Hopper session JWT encoding the user's verified GitHub identity.
 */
export function createSessionToken(
  user: GitHubUserProfile,
  userId: string,
  userProfileId: string,
  workspaceId: string,
  options: { expiresInSeconds?: number } = {}
): string {
  const isProduction = process.env.NODE_ENV === 'production';
  const configuredSecret = process.env.JWT_SECRET || process.env.SUPABASE_JWT_SECRET;
  if (isProduction && (!configuredSecret || configuredSecret === DEFAULT_DEV_JWT_SECRET)) {
    throw new Error('JWT_SECRET or SUPABASE_JWT_SECRET must be explicitly configured in production environments');
  }
  const secret = configuredSecret || DEFAULT_DEV_JWT_SECRET;
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = options.expiresInSeconds ?? 7 * 24 * 60 * 60; // 7 days default

  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');

  const payloadB64 = Buffer.from(
    JSON.stringify({
      jti: crypto.randomUUID(),
      sub: userId,
      user_id: userId,
      profile_id: userProfileId,
      current_workspace_id: workspaceId,
      github_user_id: user.id,
      login: user.login,
      email: user.email,
      name: user.name,
      avatar_url: user.avatarUrl,
      role: 'authenticated',
      iat: now,
      nbf: now - 10,
      exp: now + expiresIn,
      aud: 'authenticated',
      iss: process.env.APP_URL || 'https://hopper.dev',
    })
  ).toString('base64url');

  const signingInput = `${headerB64}.${payloadB64}`;
  const signatureB64 = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${headerB64}.${payloadB64}.${signatureB64}`;
}
