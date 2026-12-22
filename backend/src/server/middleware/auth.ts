import { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { ApiError } from './error-handler.js';
import {
  AuthIdentityProvider,
  UserProfileRepository,
} from '../../db/repositories/user-profile.repository.js';
import type { UserProfile } from '../../db/types.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { ensureActiveWorkspace } from '../../lib/workspaces/active-workspace.js';
import { isJwtTokenRevoked } from '../../lib/security/session-revocation.js';
import { recordTelemetryEvent } from '../../lib/telemetry/event-recorder.js';

export interface AuthenticatedUser {
  id: string;
  email?: string;
  email_verified?: boolean;
  role?: string;
  login?: string;
  github_user_id?: number;
  avatar_url?: string;
  app_metadata?: Record<string, any>;
  user_metadata?: Record<string, any>;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      userProfileId?: string;
      /** Loaded during authenticateRequest to avoid duplicate profile queries downstream. */
      userProfile?: UserProfile;
      /** Set when first-sign-in bootstrap created or repaired the active tenant. */
      activeWorkspaceId?: string;
    }
  }
}

export interface JwtVerificationOptions {
  secret?: string;
  publicKey?: string;
  expectedIssuer?: string;
  expectedAudience?: string;
  clockToleranceSeconds?: number;
}

export const DEFAULT_DEV_JWT_SECRET = 'CHANGE_ME_LOCAL_DEV_JWT_SECRET_MIN_32_BYTES';

/**
 * Canonical UUID shape used by every identity and tenant primary key. A `sub`
 * claim that does not match it can never resolve to a profile row.
 */
export const UUID_SUBJECT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates and decodes a Supabase JWT token according to RFC 7519 / RFC 7515 standards.
 * Supports HS256, RS256, and ES256 with strict claim enforcement.
 */
export function verifyJwtToken(token: string, options: JwtVerificationOptions = {}): any {
  if (!token || typeof token !== 'string') {
    throw ApiError.unauthorized('Missing or malformed JWT token');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw ApiError.unauthorized('Malformed JWT token structure: expected 3 dot-separated segments');
  }

  const [headerB64, payloadB64, signatureB64] = parts;

  // 1. Parse header
  let header: { alg?: string; typ?: string };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  } catch (_e) {
    throw ApiError.unauthorized('Malformed JWT header: invalid Base64URL JSON');
  }

  if (!header.alg || typeof header.alg !== 'string') {
    throw ApiError.unauthorized('JWT header missing required "alg" parameter');
  }

  // 2. Reject insecure or unsupported algorithms
  const alg = header.alg.toUpperCase();
  if (alg === 'NONE') {
    throw ApiError.unauthorized('Insecure JWT algorithm "none" is strictly forbidden');
  }

  const allowedAlgs = ['HS256', 'RS256', 'ES256'];
  if (!allowedAlgs.includes(alg)) {
    throw ApiError.unauthorized(`Unsupported JWT algorithm "${header.alg}". Expected one of: ${allowedAlgs.join(', ')}`);
  }

  // 3. Cryptographic signature verification
  const signingInput = `${headerB64}.${payloadB64}`;
  const signatureBuffer = Buffer.from(signatureB64, 'base64url');

  if (alg === 'HS256') {
    const isProduction = process.env.NODE_ENV === 'production';
    const configuredSecret = options.secret || process.env.JWT_SECRET || process.env.SUPABASE_JWT_SECRET;

    if (isProduction && (!configuredSecret || configuredSecret === DEFAULT_DEV_JWT_SECRET)) {
      throw ApiError.internal('JWT verification failed: JWT_SECRET or SUPABASE_JWT_SECRET must be explicitly configured in production environments');
    }

    const secret = configuredSecret || DEFAULT_DEV_JWT_SECRET;
    if (!secret) {
      throw ApiError.internal('JWT verification failed: JWT_SECRET is not configured');
    }

    const calculatedSig = crypto.createHmac('sha256', secret).update(signingInput).digest();

    if (
      signatureBuffer.length !== calculatedSig.length ||
      !crypto.timingSafeEqual(signatureBuffer, calculatedSig)
    ) {
      throw ApiError.unauthorized('Invalid JWT token signature');
    }
  } else if (alg === 'RS256' || alg === 'ES256') {
    const publicKey = options.publicKey || process.env.SUPABASE_JWT_PUBLIC_KEY;
    if (!publicKey) {
      throw ApiError.internal(`JWT verification failed: Public key for ${alg} is not configured`);
    }

    const verifier = crypto.createVerify(alg === 'RS256' ? 'RSA-SHA256' : 'SHA256');
    verifier.update(signingInput);
    const isValid =
      alg === 'ES256'
        ? verifier.verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, signatureBuffer)
        : verifier.verify(publicKey, signatureBuffer);

    if (!isValid) {
      throw ApiError.unauthorized(`Invalid ${alg} signature`);
    }
  }

  // 4. Parse payload
  let payload: any;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch (_e) {
    throw ApiError.unauthorized('Malformed JWT payload: invalid Base64URL JSON');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const tolerance = options.clockToleranceSeconds ?? 60;

  // 5. Expiration check (exp)
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp + tolerance < nowSec) {
    throw ApiError.unauthorized('JWT token has expired or is missing a valid expiry');
  }

  // 6. Not Before check (nbf)
  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== 'number' || payload.nbf - tolerance > nowSec) {
      throw ApiError.unauthorized('JWT token is not active yet (nbf)');
    }
  }

  // 7. Audience check (aud)
  const expectedAud = options.expectedAudience ?? 'authenticated';
  if (expectedAud) {
    const tokenAud = payload.aud;
    const audMatches = Array.isArray(tokenAud)
      ? tokenAud.includes(expectedAud)
      : tokenAud === expectedAud;

    if (!audMatches) {
      throw ApiError.unauthorized(`Invalid token audience: expected "${expectedAud}", got "${tokenAud}"`);
    }
  }

  // 8. Issuer check (iss)
  if (options.expectedIssuer) {
    if (!payload.iss || payload.iss !== options.expectedIssuer) {
      throw ApiError.unauthorized(`Invalid token issuer: expected "${options.expectedIssuer}", got "${payload.iss}"`);
    }
  } else if (payload.iss) {
    const allowedIssuers = new Set<string>([
      'https://hopper.dev',
      'http://localhost:3000',
    ]);
    if (process.env.APP_URL) allowedIssuers.add(process.env.APP_URL);
    if (process.env.SUPABASE_URL) allowedIssuers.add(`${process.env.SUPABASE_URL}/auth/v1`);
    if (process.env.NEXT_PUBLIC_SUPABASE_URL) allowedIssuers.add(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`);

    if (!allowedIssuers.has(payload.iss)) {
      throw ApiError.unauthorized(`Invalid token issuer: got "${payload.iss}"`);
    }
  }

  // 9. Subject identity check (sub)
  // `sub` must be an opaque-but-typed identity: every profile, workspace and
  // tenant row is keyed by a UUID, so a non-UUID subject can only ever fail
  // deep inside a repository (surfacing as a 5xx). Reject it at the boundary.
  if (!payload.sub || typeof payload.sub !== 'string' || !UUID_SUBJECT_PATTERN.test(payload.sub)) {
    throw ApiError.unauthorized('JWT token does not contain a valid user identity (sub claim)');
  }

  return payload;
}

export function extractAuthToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  // Check parsed cookies if cookie-parser is installed
  if ((req as any).cookies?.hopper_session) {
    return (req as any).cookies.hopper_session;
  }

  // Parse Cookie header directly (zero-dependency serverless compatibility)
  if (req.headers.cookie) {
    const match = req.headers.cookie.match(/(?:^|;\s*)hopper_session=([^;]+)/);
    if (match) {
      try {
        return decodeURIComponent(match[1]);
      } catch {
        return null;
      }
    }
  }

  return null;
}

export interface AuthMiddlewareOptions {
  /**
   * When false, a valid JWT for a not-yet-known identity does not create a
   * profile row. `/api/auth/supabase/sync` uses this so its verified-email
   * linking flow can run before a duplicate profile is provisioned.
   */
  autoProvisionProfile?: boolean;
}

function resolveLinkedIdentity(user: AuthenticatedUser): {
  provider: AuthIdentityProvider;
  providerUserId: string;
} {
  if (user.app_metadata?.provider === 'github') {
    return {
      provider: 'supabase_github',
      providerUserId: user.github_user_id !== undefined ? String(user.github_user_id) : user.id,
    };
  }
  return { provider: 'email', providerUserId: user.id };
}

async function authenticateRequest(
  req: Request,
  profileRepo: UserProfileRepository,
  workspaceRepo: WorkspaceRepository,
  options: AuthMiddlewareOptions = {}
): Promise<boolean> {
  const token = extractAuthToken(req);
  if (!token) return false;

  const payload = verifyJwtToken(token);

  let revoked = false;
  try {
    revoked = await isJwtTokenRevoked(token);
  } catch (revocationErr) {
    if (revocationErr instanceof ApiError) throw revocationErr;
    throw new ApiError(
      503,
      'SESSION_REVOCATION_UNAVAILABLE',
      'Session revocation lookup is temporarily unavailable. Please retry shortly.'
    );
  }
  if (revoked) {
    void recordTelemetryEvent({
      eventName: 'security.revoked_token_rejected',
      category: 'security',
      status: 'rejected',
      attributes: { sub: payload.sub },
    });
    throw ApiError.unauthorized('Session has been revoked');
  }

  const rawGithubId = payload.github_user_id ?? payload.user_metadata?.provider_id;
  const parsedGithubId = rawGithubId !== undefined && rawGithubId !== null ? Number(rawGithubId) : undefined;
  req.user = {
    id: payload.sub,
    email: payload.email,
    email_verified: payload.email_verified === true,
    role: payload.role || 'authenticated',
    login: payload.login || payload.user_metadata?.user_name || (payload.email ? payload.email.split('@')[0] : 'user'),
    github_user_id: Number.isFinite(parsedGithubId) ? parsedGithubId : undefined,
    avatar_url: payload.avatar_url || payload.user_metadata?.avatar_url,
    app_metadata: payload.app_metadata,
    user_metadata: payload.user_metadata,
  };

  // Resolve the linked UserProfile strictly from the authenticated `sub` claim.
  // Never resolve by username, email, or unverified JWT metadata.
  try {
    let profile = await profileRepo.findByUserId(payload.sub);
    let linkedViaVerifiedIdentity = false;
    if (!profile) {
      const identity = resolveLinkedIdentity(req.user!);
      profile = await profileRepo.findByLinkedIdentity(identity.provider, identity.providerUserId);
      linkedViaVerifiedIdentity = Boolean(profile);
    }
    if (!profile) {
      if (options.autoProvisionProfile === false) {
        return true;
      }
      // Auto-provision the profile row only. Identity attributes (GitHub id,
      // provider) belong to the explicit OAuth / identity-linking flow, which
      // can reconcile an existing account; writing them here would collide with
      // an account already linked to the same GitHub user.
      profile = await profileRepo.upsert({
        userId: payload.sub,
        username: req.user.login,
        email: req.user.email || null,
        emailVerified: req.user.email_verified === true,
        fullName: payload.name || payload.user_metadata?.full_name || req.user.login,
        avatarUrl: req.user.avatar_url,
        authProvider: payload.app_metadata?.provider === 'github' ? 'supabase_github' : 'github',
      });
    }
    if (profile.user_id !== payload.sub && !linkedViaVerifiedIdentity) {
      throw ApiError.forbidden('Authenticated profile does not match session identity');
    }
    req.userProfileId = profile.id;
    req.userProfile = profile;

    // First sign-in bootstrap (or recovery from a deleted workspace): a profile
    // without an active workspace would dead-end every tenant route. Only the
    // null case pays for the lookup, so onboarded users keep a single query.
    if (!profile.current_workspace_id) {
      try {
        const context = await ensureActiveWorkspace(workspaceRepo, profileRepo, profile);
        req.activeWorkspaceId = context.currentWorkspace.id;
      } catch (bootstrapErr) {
        if (bootstrapErr instanceof ApiError) throw bootstrapErr;
        throw new ApiError(
          503,
          'WORKSPACE_BOOTSTRAP_UNAVAILABLE',
          'Your default workspace could not be prepared. Please retry shortly.'
        );
      }
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // A unique-violation here means another auth identity already claims an
    // attribute of this profile (typically the same GitHub account reached
    // through a second provider). That is a resolvable account state, not an
    // outage, so it must not be reported as 5xx.
    if ((err as { code?: string })?.code === '23505') {
      throw new ApiError(
        409,
        'ACCOUNT_IDENTITY_CONFLICT',
        'This identity is already linked to another Hopper account. Sign in with the provider you originally used.'
      );
    }
    throw new ApiError(503, 'AUTH_PROFILE_UNAVAILABLE', 'Account profile could not be loaded. Please retry shortly.');
  }

  return true;
}

/**
 * Authentication Middleware.
 * Enforces valid Hopper / Supabase JWT token via Authorization Bearer header
 * or secure same-origin HttpOnly `hopper_session` cookie.
 * Never accepts unverified payloads or spoofed headers.
 */
export function requireAuth(
  userProfileRepo?: UserProfileRepository,
  workspaceRepo?: WorkspaceRepository,
  options: AuthMiddlewareOptions = {}
) {
  const profileRepo = userProfileRepo || new UserProfileRepository();
  const wsRepo = workspaceRepo || new WorkspaceRepository();

  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const authenticated = await authenticateRequest(req, profileRepo, wsRepo, options);
      if (!authenticated) {
        throw ApiError.unauthorized('Missing or malformed Authorization header');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Optional Authentication Middleware.
 * Verifies JWT signature, claims, revocation, and profile when present,
 * and clears identity cleanly when missing, invalid, expired, or revoked.
 */
export function optionalAuth(
  userProfileRepo?: UserProfileRepository,
  workspaceRepo?: WorkspaceRepository
) {
  const profileRepo = userProfileRepo || new UserProfileRepository();
  const wsRepo = workspaceRepo || new WorkspaceRepository();

  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      await authenticateRequest(req, profileRepo, wsRepo, { autoProvisionProfile: false });
    } catch {
      req.user = undefined;
      req.userProfileId = undefined;
      req.userProfile = undefined;
      req.activeWorkspaceId = undefined;
    }
    next();
  };
}
