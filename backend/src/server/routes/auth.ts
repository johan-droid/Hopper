/**
 * GitHub Authentication & Synchronization Router.
 * Implements pure GitHub OAuth, Personal Access Token (PAT) authentication,
 * current user session inspection, and full organization/repository sync.
 */

import crypto from 'node:crypto';
import { Router, Request, Response, NextFunction } from 'express';
import {
  getGitHubOAuthUrl,
  exchangeCodeForToken,
  fetchGitHubUser,
  verifyGitHubToken,
  createSessionToken,
  createSyntheticGitHubToken,
  githubIdToUuid,
  generateSignedOAuthState,
  verifySignedOAuthState,
  SYNTHETIC_GITHUB_USER_ID,
  GitHubUserProfile,
} from '../../lib/github/user-auth.js';
import { GitHubSyncService } from '../../lib/github/sync-service.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { WorkspaceSyncRepository } from '../../db/repositories/workspace-sync.repository.js';
import { extractAuthToken, optionalAuth, requireAuth, verifyJwtToken } from '../middleware/auth.js';
import { canAccessWorkspace, UUID_REGEX } from '../middleware/tenant-access.js';
import { ApiError } from '../middleware/error-handler.js';
import { checkTenantRateLimit, claimWebhookDelivery } from '../../queue/coordination.js';
import { enqueueGitHubSyncJob } from '../../queue/ci-queue.js';
import { encryptSecret } from '../../lib/security/credential-crypto.js';
import { revokeJwtToken } from '../../lib/security/session-revocation.js';
import { recordTelemetryEvent } from '../../lib/telemetry/event-recorder.js';

async function enforceAuthRateLimit(req: Request, bucket: string, maxRequests: number): Promise<void> {
  const enforce = process.env.NODE_ENV !== 'test' || req.headers['x-enforce-rate-limit'] === 'true';
  if (!enforce) return;

  const clientKey = `auth:${bucket}:${req.ip || 'unknown'}`;
  const { allowed } = await checkTenantRateLimit(clientKey, maxRequests, 60);
  if (!allowed) {
    await recordTelemetryEvent({
      eventName: 'security.auth_rate_limited',
      category: 'security',
      status: 'blocked',
      requestId: req.headers['x-request-id'] as string | undefined,
      attributes: { bucket },
    });
    throw new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many authentication requests. Please retry shortly.');
  }
}

// In-memory OAuth state cache (10 min expiry)
const oauthStateCache = new Set<string>();

export function createAuthRouter(
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  orgRepo: OrganizationRepository = new OrganizationRepository(),
  repoRepo: RepositoryRepository = new RepositoryRepository(),
  syncStateRepo: WorkspaceSyncRepository = new WorkspaceSyncRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);
  const syncService = new GitHubSyncService(orgRepo, repoRepo, workspaceRepo, userProfileRepo);

  const stageAndEnqueueGitHubSync = async (params: {
    workspaceId: string;
    userProfileId: string;
    githubUser: GitHubUserProfile;
    accessToken?: string | null;
    preserveExistingToken?: boolean;
  }): Promise<{ status: 'queued' | 'failed'; jobId?: string; syncRequestId?: string }> => {
    const syncRequestId = crypto.randomUUID();
    try {
      let encryptedToken: string | null = null;
      if (params.accessToken && process.env.HOPPER_ENCRYPTION_KEY?.trim()) {
        encryptedToken = encryptSecret(params.accessToken);
      }
      await syncStateRepo.enqueueSyncState({
        workspaceId: params.workspaceId,
        userProfileId: params.userProfileId,
        syncRequestId,
        encryptedToken,
        preserveExistingToken: params.preserveExistingToken,
      });
      const queued = await enqueueGitHubSyncJob({
        workspaceId: params.workspaceId,
        userProfileId: params.userProfileId,
        syncRequestId,
        githubUser: {
          id: params.githubUser.id,
          login: params.githubUser.login,
          name: params.githubUser.name ?? null,
          email: params.githubUser.email ?? null,
          avatarUrl: params.githubUser.avatarUrl,
          company: params.githubUser.company ?? null,
        },
      });
      return { status: 'queued', jobId: queued.jobId, syncRequestId };
    } catch (syncErr: any) {
      console.warn(`[Auth] Background sync enqueue warning: ${syncErr?.message || 'unknown'}`);
      await syncStateRepo
        .markRetryableFailure(
          params.workspaceId,
          'Background repository sync could not be queued',
          syncRequestId
        )
        .catch(() => undefined);
      return { status: 'failed' };
    }
  };

  /**
   * GET /api/auth/github
   * Initiates GitHub OAuth flow.
   */
  router.get('/github', (req: Request, res: Response) => {
    const state = generateSignedOAuthState();
    oauthStateCache.add(state);
    setTimeout(() => oauthStateCache.delete(state), 10 * 60 * 1000);

    // redirect_uri is never accepted from the client: GitHub validates it against
    // the registered callback URL for the OAuth app, and a client-supplied value
    // opens a prefix-match open-redirect surface.
    const authUrl = getGitHubOAuthUrl(state);

    if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
      res.json({ url: authUrl, state });
    } else {
      res.redirect(authUrl);
    }
  });

  /**
   * GET /api/auth/github/callback
   * Handles GitHub OAuth callback.
   */
  router.get('/github/callback', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await enforceAuthRateLimit(req, 'oauth_callback', 30);

      const oauthError = req.query.error as string | undefined;
      const oauthErrorDesc = req.query.error_description as string | undefined;
      if (oauthError) {
        const frontendUrl = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
        if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
          throw ApiError.unauthorized(oauthErrorDesc || `GitHub authorization failed (${oauthError})`);
        }
        return res.redirect(
          `${frontendUrl}/login?error=${encodeURIComponent(oauthError)}${
            oauthErrorDesc ? `&error_description=${encodeURIComponent(oauthErrorDesc.slice(0, 200))}` : ''
          }`
        );
      }

      const code = req.query.code as string;
      const state = req.query.state as string;

      if (!code) {
        throw ApiError.badRequest('Missing GitHub authorization code');
      }

      // Verify signed state in all non-test environments OR whenever a state parameter is supplied
      const requireState = process.env.NODE_ENV !== 'test' || Boolean(state);
      if (requireState) {
        const isStateValid = Boolean(
          state && (verifySignedOAuthState(state) || oauthStateCache.has(state))
        );
        if (!isStateValid) {
          await recordTelemetryEvent({
            eventName: 'security.oauth_state_invalid',
            category: 'security',
            status: 'rejected',
            requestId: req.headers['x-request-id'] as string | undefined,
          });
          throw ApiError.unauthorized('Invalid, expired, or tampered OAuth state parameter');
        }

        // Single-use claim prevents replaying a valid signed state within its 10m TTL
        const stateHash = crypto.createHash('sha256').update(state).digest('hex');
        const singleUseClaim = await claimWebhookDelivery(`oauth_state:${stateHash}`, 600);
        if (!singleUseClaim) {
          await recordTelemetryEvent({
            eventName: 'security.oauth_state_replay',
            category: 'security',
            status: 'rejected',
            requestId: req.headers['x-request-id'] as string | undefined,
          });
          throw ApiError.unauthorized('OAuth state parameter has already been consumed');
        }
      }
      if (state && oauthStateCache.has(state)) {
        oauthStateCache.delete(state);
      }

      // 1. Exchange code for access token
      const { accessToken } = await exchangeCodeForToken(code);

      // 2. Fetch authoritative user details from GitHub
      const ghUser = await fetchGitHubUser(accessToken);

      // 3. Resolve or upsert UserProfile
      // Deterministic UUID for the GitHub user ID
      const userUuid = githubIdToUuid(ghUser.id);

      const profile = await userProfileRepo.upsert({
        userId: userUuid,
        username: ghUser.login,
        email: ghUser.email || null,
        emailVerified: Boolean(ghUser.email),
        githubUserId: ghUser.id,
        authProvider: 'github',
        fullName: ghUser.name,
        avatarUrl: ghUser.avatarUrl,
        bio: ghUser.company || undefined,
        role: 'developer',
      });

      // 4. Resolve or create default personal workspace
      const userWorkspaces = await workspaceRepo.listByUserId(profile.id);
      let activeWorkspaceId = profile.current_workspace_id;

      if (!activeWorkspaceId || !userWorkspaces.some((w) => w.id === activeWorkspaceId)) {
        if (userWorkspaces.length > 0) {
          activeWorkspaceId = userWorkspaces[0].id;
        } else {
          const newWs = await workspaceRepo.create({
            name: `${ghUser.login}'s Workspace`,
            type: 'personal',
            ownerId: profile.id,
            description: `Default personal workspace for @${ghUser.login}`,
            isPublic: false,
          });
          activeWorkspaceId = newWs.id;
        }
        await userProfileRepo.updateCurrentWorkspace(profile.id, activeWorkspaceId);
      }

      // 5. Mint Hopper Session Token encoding verified user identity (no leaked provider token)
      const token = createSessionToken(ghUser, userUuid, profile.id, activeWorkspaceId);

      // 6. Set secure HttpOnly, SameSite=Lax cookie for same-origin session
      res.cookie('hopper_session', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      });

      // 7. Enqueue repository synchronization asynchronously via durable PostgreSQL outbox + Vercel Queues.
      // Never block OAuth login completion on external GitHub repository pagination.
      const syncQueued = await stageAndEnqueueGitHubSync({
        workspaceId: activeWorkspaceId,
        userProfileId: profile.id,
        githubUser: ghUser,
        accessToken,
      });

      // 8. Complete login without leaking session tokens into URL query strings
      const frontendUrl = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
      const redirectTarget = `${frontendUrl}/app/overview`;
      const wantsJson = Boolean(
        req.headers.accept?.includes('application/json') || req.query.format === 'json'
      );

      if (wantsJson) {
        // Browser sessions are cookie-only: never expose the session JWT in the
        // OAuth callback JSON body. Programmatic token endpoints remain explicit.
        res.json({
          success: true,
          user: ghUser,
          profileId: profile.id,
          workspaceId: activeWorkspaceId,
          sync: syncQueued,
        });
      } else {
        res.redirect(redirectTarget);
      }
    } catch (err: any) {
      const wantsJson = Boolean(
        req.headers.accept?.includes('application/json') || req.query.format === 'json'
      );
      if (wantsJson) {
        next(err);
        return;
      }
      const frontendUrl = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
      const rawMessage = err instanceof Error ? err.message : 'GitHub authorization failed';
      const safeDescription = rawMessage.slice(0, 200);
      const errorCode = err instanceof ApiError ? err.code : 'oauth_callback_failed';
      res.redirect(
        `${frontendUrl}/login?error=${encodeURIComponent(errorCode)}&error_description=${encodeURIComponent(safeDescription)}`
      );
    }
  });

  /**
   * POST /api/auth/github/token
   * Direct authentication via GitHub Personal Access Token or OAuth token.
   * Public PAT sign-in is retired in production in favor of GitHub OAuth Web Application flow.
   */
  router.post('/github/token', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (process.env.NODE_ENV === 'production') {
        const internalKey = process.env.INTERNAL_SERVICE_KEY;
        const isInternal = Boolean(internalKey && req.headers['x-hopper-internal-auth'] === internalKey);
        if (!isInternal) {
          throw ApiError.forbidden('Public Personal Access Token login is retired. Please authenticate via GitHub OAuth.');
        }
      }
      await enforceAuthRateLimit(req, 'token_login', 20);

      const { token: ghToken } = req.body;

      if (!ghToken || typeof ghToken !== 'string') {
        throw ApiError.badRequest('GitHub token is required');
      }

      // 1. Verify GitHub Token directly
      const ghUser = await verifyGitHubToken(ghToken);

      // 2. Resolve or upsert UserProfile
      const userUuid = githubIdToUuid(ghUser.id);

      const profile = await userProfileRepo.upsert({
        userId: userUuid,
        username: ghUser.login,
        email: ghUser.email || null,
        emailVerified: Boolean(ghUser.email),
        githubUserId: ghUser.id,
        authProvider: 'github',
        fullName: ghUser.name,
        avatarUrl: ghUser.avatarUrl,
        bio: ghUser.company || undefined,
        role: 'developer',
      });

      // 3. Resolve or create default personal workspace
      const userWorkspaces = await workspaceRepo.listByUserId(profile.id);
      let activeWorkspaceId = profile.current_workspace_id;

      if (!activeWorkspaceId || !userWorkspaces.some((w) => w.id === activeWorkspaceId)) {
        if (userWorkspaces.length > 0) {
          activeWorkspaceId = userWorkspaces[0].id;
        } else {
          const newWs = await workspaceRepo.create({
            name: `${ghUser.login}'s Workspace`,
            type: 'personal',
            ownerId: profile.id,
            description: `Default personal workspace for @${ghUser.login}`,
            isPublic: false,
          });
          activeWorkspaceId = newWs.id;
        }
        await userProfileRepo.updateCurrentWorkspace(profile.id, activeWorkspaceId);
      }

      // 4. Mint Hopper Session JWT (no leaked provider credentials)
      const sessionToken = createSessionToken(ghUser, userUuid, profile.id, activeWorkspaceId);

      // 5. Set secure HttpOnly cookie
      res.cookie('hopper_session', sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      // 6. Enqueue asynchronous background sync without blocking session issuance
      const syncQueued = await stageAndEnqueueGitHubSync({
        workspaceId: activeWorkspaceId,
        userProfileId: profile.id,
        githubUser: ghUser,
        accessToken: ghToken,
      });

      res.json({
        success: true,
        token: sessionToken,
        user: ghUser,
        profile,
        workspaceId: activeWorkspaceId,
        sync: syncQueued,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/auth/logout
   * Invalidates session cookie and revokes active JWT server-side.
   */
  router.post('/logout', async (req: Request, res: Response) => {
    const token = extractAuthToken(req);
    if (token) {
      let exp: number | undefined;
      try {
        const claims = verifyJwtToken(token);
        exp = claims.exp;
      } catch {
        // Still record hash even if already near expiry
      }
      await revokeJwtToken(token, exp, req.userProfileId);
    }

    res.clearCookie('hopper_session', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    res.json({ success: true, message: 'Logged out successfully' });
  });

  /**
   * POST /api/auth/dev-login
   * One-click development authentication using the default GitHub profile.
   * Eliminates the need for manual API tokens during development.
   */
  router.post('/dev-login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isProduction = process.env.NODE_ENV === 'production';
      if (isProduction) {
        throw ApiError.forbidden('Development authentication is disabled in production environments');
      }
      await enforceAuthRateLimit(req, 'dev_login', 20);

      const login = (req.body?.login as string) || 'johan-droid';
      const devToken = createSyntheticGitHubToken(`dev-login-${login}`);
      const ghUser = await fetchGitHubUser(devToken);
      const userUuid = githubIdToUuid(ghUser.id);

      const profile = await userProfileRepo.upsert({
        userId: userUuid,
        username: ghUser.login,
        email: ghUser.email || null,
        emailVerified: Boolean(ghUser.email),
        githubUserId: ghUser.id,
        authProvider: 'github',
        fullName: ghUser.name,
        avatarUrl: ghUser.avatarUrl,
        bio: ghUser.company || undefined,
        role: 'developer',
      });

      const userWorkspaces = await workspaceRepo.listByUserId(profile.id);
      let activeWorkspaceId = profile.current_workspace_id;

      if (!activeWorkspaceId || !userWorkspaces.some((w) => w.id === activeWorkspaceId)) {
        if (userWorkspaces.length > 0) {
          activeWorkspaceId = userWorkspaces[0].id;
        } else {
          const newWs = await workspaceRepo.create({
            name: `${ghUser.login}'s Workspace`,
            type: 'personal',
            ownerId: profile.id,
            description: `Default personal workspace for @${ghUser.login}`,
            isPublic: false,
          });
          activeWorkspaceId = newWs.id;
        }
        await userProfileRepo.updateCurrentWorkspace(profile.id, activeWorkspaceId);
      }

      // Initial sync using authoritative session
      const syncResult = await syncService.syncUserGitHubResources({
        githubToken: devToken,
        githubUser: ghUser,
        userProfileId: profile.id,
        workspaceId: activeWorkspaceId,
      });

      const sessionToken = createSessionToken(ghUser, userUuid, profile.id, activeWorkspaceId);

      res.cookie('hopper_session', sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.json({
        success: true,
        token: sessionToken,
        user: ghUser,
        profile,
        workspaceId: activeWorkspaceId,
        sync: {
          organizationsSynced: syncResult.stats.organizationsSynced,
          repositoriesSynced: syncResult.stats.repositoriesSynced,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  const buildSessionPayload = async (req: Request) => {
    const [profile, workspaces] = req.userProfileId
      ? await Promise.all([
          userProfileRepo.findById(req.userProfileId),
          workspaceRepo.listByUserId(req.userProfileId),
        ])
      : [null, []];

    const preferredWorkspaceId = profile?.current_workspace_id ?? null;
    const currentWorkspace =
      (preferredWorkspaceId
        ? workspaces.find((w) => w.id === preferredWorkspaceId) ??
          (await workspaceRepo.findById(preferredWorkspaceId))
        : null) ||
      workspaces[0] ||
      null;

    return {
      success: true,
      authenticated: true,
      user: req.user,
      profile,
      currentWorkspaceId: currentWorkspace?.id ?? preferredWorkspaceId,
      currentWorkspace,
      workspaces,
    };
  };

  /**
   * GET /api/auth/session
   * Non-throwing session probe for browser bootstrap. Returns HTTP 200 with
   * `authenticated: false` for anonymous, invalid, expired, or revoked sessions
   * so public routes never emit console 401 noise while keeping `/api/auth/me` strict.
   */
  router.get('/session', optionalAuth(userProfileRepo), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Authorization, Cookie');

    if (!req.user) {
      res.json({
        success: true,
        authenticated: false,
        user: null,
        profile: null,
        currentWorkspaceId: null,
        currentWorkspace: null,
        workspaces: [],
      });
      return;
    }

    try {
      const payload = await buildSessionPayload(req);
      res.json(payload);
    } catch {
      res.json({
        success: true,
        authenticated: true,
        user: req.user,
        profile: null,
        currentWorkspaceId: null,
        currentWorkspace: null,
        workspaces: [],
      });
    }
  });

  /**
   * GET /api/auth/me
   * Inspect currently authenticated GitHub session (fails closed with 401 when unauthenticated).
   */
  router.get('/me', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Vary', 'Authorization, Cookie');
      const payload = await buildSessionPayload(req);
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/auth/supabase/sync
   * Associates or safely links an authenticated Supabase Auth user (GitHub OAuth or email/password)
   * with a Hopper profile and personal workspace. Never merges accounts on unverified email.
   */
  router.post('/supabase/sync', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      await enforceAuthRateLimit(req, 'supabase_sync', 30);
      if (!req.user?.id) {
        throw ApiError.unauthorized('Authenticated Supabase identity required');
      }

      const appProvider = req.user.app_metadata?.provider;
      const provider = appProvider === 'github' ? 'supabase_github' : 'email';
      const providerUserId =
        provider === 'supabase_github' && req.user.github_user_id
          ? String(req.user.github_user_id)
          : req.user.id;

      const resolved = await userProfileRepo.resolveAndLinkIdentity({
        userId: req.user.id,
        provider,
        providerUserId,
        username: req.user.login || null,
        email: req.user.email || null,
        emailVerified: req.user.email_verified === true,
        githubUserId: req.user.github_user_id ?? null,
        fullName: (req.user.user_metadata?.full_name as string) || req.user.login || null,
        avatarUrl: req.user.avatar_url || null,
      });

      if (resolved.status === 'link_blocked_unverified_email') {
        await recordTelemetryEvent({
          eventName: 'security.account_link_blocked_unverified_email',
          category: 'security',
          status: 'blocked',
          attributes: { sub: req.user.id, provider },
        });
        throw new ApiError(
          409,
          'ACCOUNT_LINK_UNVERIFIED_EMAIL',
          'An account with this email already exists and cannot be linked automatically until email ownership is verified.'
        );
      }

      const profile = resolved.profile;
      const userWorkspaces = await workspaceRepo.listByUserId(profile.id);
      let activeWorkspaceId = profile.current_workspace_id;
      if (!activeWorkspaceId || !userWorkspaces.some((w) => w.id === activeWorkspaceId)) {
        if (userWorkspaces.length > 0) {
          activeWorkspaceId = userWorkspaces[0].id;
        } else {
          const ws = await workspaceRepo.create({
            name: `${profile.username || 'Personal'}'s Workspace`,
            type: 'personal',
            ownerId: profile.id,
            description: 'Default personal workspace',
            isPublic: false,
          });
          activeWorkspaceId = ws.id;
        }
        await userProfileRepo.updateCurrentWorkspace(profile.id, activeWorkspaceId);
      }

      res.json({
        success: true,
        profile,
        workspaceId: activeWorkspaceId,
        linkedExisting: resolved.linkedExisting,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/auth/sync-status
   * Returns durable background GitHub repository sync status for the active workspace.
   */
  router.get('/sync-status', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) {
        throw ApiError.unauthorized('Authenticated profile not resolved');
      }
      const profile = await userProfileRepo.findById(req.userProfileId);
      const requestedWorkspaceId =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
          ? req.query.workspaceId.trim()
          : profile?.current_workspace_id ?? null;

      if (!requestedWorkspaceId) {
        return res.json({
          success: true,
          sync: {
            workspaceId: null,
            status: 'idle',
            activeSyncRequestId: null,
            attemptCount: 0,
            retryable: true,
            organizationsSynced: 0,
            repositoriesSynced: 0,
            lastError: null,
            startedAt: null,
            completedAt: null,
            revokedAt: null,
            updatedAt: new Date().toISOString(),
          },
        });
      }

      if (!UUID_REGEX.test(requestedWorkspaceId)) {
        throw ApiError.badRequest('Invalid workspaceId UUID');
      }

      const allowed = await canAccessWorkspace(workspaceRepo, requestedWorkspaceId, req.userProfileId);
      if (!allowed) {
        throw ApiError.forbidden('You do not have access to this workspace');
      }

      const state = await syncStateRepo.getByWorkspaceId(requestedWorkspaceId);
      return res.json({
        success: true,
        sync: state ?? {
          workspaceId: requestedWorkspaceId,
          userProfileId: req.userProfileId,
          status: 'idle',
          activeSyncRequestId: null,
          attemptCount: 0,
          retryable: true,
          organizationsSynced: 0,
          repositoriesSynced: 0,
          lastError: null,
          startedAt: null,
          completedAt: null,
          revokedAt: null,
          updatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/auth/sync
   * Enqueues durable asynchronous GitHub synchronization using staged server-side
   * credentials. Never executes repository pagination synchronously and never
   * accepts raw GitHub tokens from the frontend retry flow.
   */
  router.post('/sync', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      await enforceAuthRateLimit(req, 'sync', 15);
      if (!req.userProfileId) {
        throw ApiError.unauthorized('Authenticated profile not resolved');
      }

      const profile = await userProfileRepo.findById(req.userProfileId);
      if (!profile) {
        throw ApiError.notFound('User profile not found');
      }

      const requestedWorkspaceId =
        typeof req.body?.workspaceId === 'string' && req.body.workspaceId.trim()
          ? req.body.workspaceId.trim()
          : profile.current_workspace_id;

      if (!requestedWorkspaceId) {
        throw ApiError.badRequest('No active workspace found for synchronization');
      }
      if (!UUID_REGEX.test(requestedWorkspaceId)) {
        throw ApiError.badRequest('Invalid workspaceId UUID');
      }

      const ws = await workspaceRepo.findById(requestedWorkspaceId);
      if (!ws) {
        throw ApiError.notFound(`Workspace with ID ${requestedWorkspaceId} not found`);
      }

      const isOwner = ws.owner_id === req.userProfileId;
      if (!isOwner) {
        const members = await workspaceRepo.getMembers(requestedWorkspaceId);
        const member = members.find((m) => m.user_id === req.userProfileId);
        if (!member) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
        if (member.role === 'viewer') {
          throw ApiError.forbidden('Viewers cannot trigger repository synchronization');
        }
      }

      const existingState = await syncStateRepo.getByWorkspaceId(requestedWorkspaceId);
      if (existingState) {
        if (existingState.status === 'reauth_required' || existingState.revokedAt) {
          throw new ApiError(
            409,
            'SYNC_REAUTH_REQUIRED',
            'GitHub authorization expired or was revoked. Please sign in again.'
          );
        }
        if (existingState.status === 'queued' || existingState.status === 'syncing') {
          const updatedAtMs = new Date(existingState.updatedAt).getTime();
          const ageMs = Date.now() - updatedAtMs;
          // Prevent duplicate active sync requests within the 240s worker lease window
          if (Number.isFinite(ageMs) && ageMs < 240_000) {
            throw new ApiError(
              409,
              'SYNC_ALREADY_ACTIVE',
              'Repository synchronization is already queued or running for this workspace.'
            );
          }
        }
      }

      const ghUser: GitHubUserProfile = {
        id: req.user?.github_user_id || SYNTHETIC_GITHUB_USER_ID,
        login: req.user?.login || profile.username || 'developer',
        name: profile.full_name || profile.username || 'Developer',
        email: req.user?.email || null,
        avatarUrl: profile.avatar_url || `https://github.com/${profile.username || 'developer'}.png`,
        htmlUrl: `https://github.com/${profile.username || 'developer'}`,
      };

      const queued = await stageAndEnqueueGitHubSync({
        workspaceId: requestedWorkspaceId,
        userProfileId: profile.id,
        githubUser: ghUser,
        preserveExistingToken: true,
      });

      if (queued.status !== 'queued') {
        throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Unable to enqueue repository synchronization');
      }

      const latestState = await syncStateRepo.getByWorkspaceId(requestedWorkspaceId);

      res.status(202).json({
        success: true,
        status: 'queued',
        jobId: queued.jobId,
        syncRequestId: queued.syncRequestId,
        workspaceId: requestedWorkspaceId,
        sync: latestState,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
