/**
 * GitHub App Authentication & Installation Token Management.
 * Handles HMAC-SHA256 webhook verification, RS256 JWT generation for GitHub App authentication,
 * and scoped installation access token minting with caching.
 */

import crypto from 'node:crypto';
import { defaultGitHubApiClient } from './api-client.js';

// Token cache: maps installationId -> { token: string, expiresAt: number }
const installationTokenCache = new Map<number, { token: string; expiresAt: number }>();
const inFlightTokenRequests = new Map<number, Promise<string>>();
let mockInstallationToken: string | null = null;

export const SYNTHETIC_INSTALLATION_TOKEN_PREFIX = 'placeholder-github-installation-token:';

export function isSyntheticGitHubInstallationToken(token: string | null | undefined): boolean {
  return Boolean(token && token.startsWith(SYNTHETIC_INSTALLATION_TOKEN_PREFIX));
}

export function setMockInstallationToken(token: string | null): void {
  mockInstallationToken = token;
}

export function clearTokenCache(): void {
  installationTokenCache.clear();
  inFlightTokenRequests.clear();
  mockInstallationToken = null;
}

/**
 * Validates HMAC-SHA256 signature using timingSafeEqual to prevent timing attacks.
 */
export function verifyGitHubWebhookSignature(
  payloadRaw: string | Buffer,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  if (!/^sha256=[a-f\d]{64}$/i.test(signatureHeader)) {
    return false;
  }

  const expectedSignature = signatureHeader.slice(7).toLowerCase();
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payloadRaw);
  const computedSignature = hmac.digest('hex');

  const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
  const computedBuffer = Buffer.from(computedSignature, 'utf8');

  if (expectedBuffer.length !== computedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, computedBuffer);
}

export function generateWebhookSignature(payloadRaw: string, secret: string): string {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payloadRaw);
  return `sha256=${hmac.digest('hex')}`;
}

/**
 * Generates an RS256 signed JWT for GitHub App authentication.
 * Max validity is 10 minutes as mandated by GitHub.
 */
export function generateAppJwt(
  appId?: string,
  privateKeyPem?: string
): string {
  const id = appId || process.env.GITHUB_APP_ID;
  const privateKey = privateKeyPem || process.env.GITHUB_APP_PRIVATE_KEY;

  if (!id) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('GITHUB_APP_ID is required to generate GitHub App JWT in production');
    }
  }
  const resolvedId = id || 'CHANGE_ME_GITHUB_APP_ID';

  if (!privateKey) {
    throw new Error('GITHUB_APP_PRIVATE_KEY is required to generate GitHub App JWT');
  }

  // Handle escaped newlines in environment variable
  const normalizedKey = privateKey.includes('\\n')
    ? privateKey.replace(/\\n/g, '\n')
    : privateKey;

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iat: now - 60, // 60s in the past for clock drift
      exp: now + 10 * 60, // 10 minutes max
      iss: resolvedId,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const signature = signer.sign(normalizedKey, 'base64url');

  return `${header}.${payload}.${signature}`;
}

/**
 * Mints or retrieves a cached GitHub App Installation Access Token.
 * Tokens are cached in-memory and renewed 5 minutes prior to expiration.
 */
export async function getInstallationToken(
  installationId: number,
  options: { forceRefresh?: boolean; mockToken?: string } = {}
): Promise<string> {
  const isProduction = process.env.NODE_ENV === 'production';
  const now = Date.now();
  const explicitMock = options.mockToken || mockInstallationToken;

  if (explicitMock) {
    if (isProduction) {
      throw new Error('FATAL: Mock installation tokens are strictly prohibited in production');
    }
    installationTokenCache.set(installationId, {
      token: explicitMock,
      expiresAt: now + 50 * 60 * 1000,
    });
    return explicitMock;
  }

  const cached = installationTokenCache.get(installationId);

  // Use cached token if valid for at least 5 more minutes
  if (!options.forceRefresh && cached && cached.expiresAt > now + 5 * 60 * 1000) {
    return cached.token;
  }

  // Check in-flight promise to coalesce concurrent requests
  if (!options.forceRefresh && inFlightTokenRequests.has(installationId)) {
    return inFlightTokenRequests.get(installationId)!;
  }

  // If in mock AI provider mode without real keys in development, return deterministic synthetic token
  if (process.env.AI_PROVIDER === 'mock' || !process.env.GITHUB_APP_PRIVATE_KEY) {
    if (isProduction) {
      throw new Error('FATAL: GITHUB_APP_PRIVATE_KEY is required in production to mint GitHub App installation tokens');
    }
    const syntheticToken = `${SYNTHETIC_INSTALLATION_TOKEN_PREFIX}${installationId}:${now}`;
    installationTokenCache.set(installationId, {
      token: syntheticToken,
      expiresAt: now + 50 * 60 * 1000,
    });
    return syntheticToken;
  }

  const tokenPromise = (async () => {
    try {
      const appJwt = generateAppJwt();
      const response = await defaultGitHubApiClient.request<{ token: string; expires_at: string }>(
        `https://api.github.com/app/installations/${installationId}/access_tokens`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${appJwt}`,
          },
          skipRateLimit: true,
        }
      );

      const data = response.data;
      if (!data || typeof data.token !== 'string' || !data.token.trim()) {
        throw new Error('GitHub installation token response is missing a valid token');
      }
      const expiresAt = new Date(data.expires_at).getTime();
      if (!Number.isFinite(expiresAt)) {
        throw new Error('GitHub installation token response is missing a valid expires_at timestamp');
      }

      installationTokenCache.set(installationId, {
        token: data.token,
        expiresAt,
      });

      return data.token;
    } catch (err: any) {
      if (isProduction) {
        throw err;
      }
      // If request fails in development, fallback to synthetic token
      const fallbackToken = `${SYNTHETIC_INSTALLATION_TOKEN_PREFIX}${installationId}:fallback`;
      installationTokenCache.set(installationId, {
        token: fallbackToken,
        expiresAt: now + 15 * 60 * 1000,
      });
      return fallbackToken;
    } finally {
      inFlightTokenRequests.delete(installationId);
    }
  })();

  inFlightTokenRequests.set(installationId, tokenPromise);
  return tokenPromise;
}
