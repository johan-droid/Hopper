import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { UUID_REGEX } from '../middleware/tenant-access.js';
import { ensureActiveWorkspace } from '../../lib/workspaces/active-workspace.js';
import { recordWorkspaceAudit, recordTelemetryEvent } from '../../lib/telemetry/event-recorder.js';

const UpdateProfileSchema = z.object({
  username: z.string().min(1).max(64).optional(),
  fullName: z.string().max(120).optional(),
  avatarUrl: z.string().url().max(500).refine((v) => v.startsWith('https://') || v.startsWith('http://'), {
    message: 'avatarUrl must use http or https',
  }).optional(),
  bio: z.string().max(500).optional(),
});

export function createUserRouter(
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // Get current user profile
  router.get('/profile', auth, async (req: Request, res: Response, next) => {
    try {
      if (!req.userProfileId) {
        throw ApiError.unauthorized('Authenticated profile not resolved');
      }
      let profile = await userProfileRepo.findById(req.userProfileId);
      if (!profile) {
        // Auto-initialize profile on first query
        profile = await userProfileRepo.upsert({
          userId: req.user!.id,
          username: req.user!.email ? req.user!.email.split('@')[0] : `user-${req.user!.id.slice(0, 8)}`,
        });
      }
      const { profile: activeProfile } = await ensureActiveWorkspace(
        workspaceRepo,
        userProfileRepo,
        profile
      );

      res.json({ success: true, profile: activeProfile });
    } catch (err) {
      next(err);
    }
  });

  // Upsert profile data
  router.put('/profile', auth, async (req: Request, res: Response, next) => {
    try {
      const parsed = UpdateProfileSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid profile update payload', parsed.error.flatten());
      }
      if (!req.userProfileId) {
        throw ApiError.unauthorized('Authenticated profile not resolved');
      }
      const existing = await userProfileRepo.findById(req.userProfileId);
      if (!existing) {
        throw ApiError.notFound('User profile not found');
      }
      const { username, fullName, avatarUrl, bio } = parsed.data;

      const profile = await userProfileRepo.upsert({
        userId: existing.user_id,
        username,
        fullName,
        avatarUrl,
        bio,
      });
      const { profile: activeProfile } = await ensureActiveWorkspace(
        workspaceRepo,
        userProfileRepo,
        profile
      );

      await recordWorkspaceAudit({
        workspaceId: activeProfile.current_workspace_id,
        actorProfileId: activeProfile.id,
        action: 'user.profile_updated',
        resourceType: 'user_profile',
        resourceId: activeProfile.id,
        metadata: { fieldsUpdated: Object.keys(parsed.data) },
        ipAddress: req.ip,
        requestId: req.headers['x-request-id'] as string | undefined,
      });

      res.json({ success: true, profile: activeProfile });
    } catch (err) {
      next(err);
    }
  });

  // Switch current active workspace
  router.patch('/profile/workspace', auth, async (req: Request, res: Response, next) => {
    try {
      const { workspaceId } = req.body ?? {};
      if (!workspaceId || typeof workspaceId !== 'string') {
        throw ApiError.badRequest('workspaceId is required');
      }
      if (!UUID_REGEX.test(workspaceId)) {
        throw ApiError.badRequest('Invalid workspaceId UUID');
      }
      if (!req.userProfileId) {
        throw ApiError.unauthorized('Authenticated profile not resolved');
      }

      // Ensure user profile exists
      let profile = await userProfileRepo.findById(req.userProfileId);
      if (!profile) {
        profile = await userProfileRepo.upsert({
          userId: req.user!.id,
        });
      }

      // Verify the target workspace exists and the caller has tenant membership.
      // Public read access is not membership: switching the active tenant to a
      // workspace the caller does not belong to would violate the active
      // workspace invariant and immediately be repaired away.
      const workspace = await workspaceRepo.findById(workspaceId);
      const role = workspace
        ? await workspaceRepo.getUserRoleInWorkspace(workspaceId, profile.id)
        : null;
      if (!workspace || !role) {
        throw ApiError.forbidden('You do not have access to this workspace');
      }

      const updated = await userProfileRepo.updateCurrentWorkspace(profile.id, workspaceId);
      await recordTelemetryEvent({
        workspaceId,
        eventName: 'workspace.switched',
        category: 'product',
        status: 'ok',
        requestId: req.headers['x-request-id'] as string | undefined,
      });
      res.json({ success: true, profile: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

