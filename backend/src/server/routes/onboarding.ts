/**
 * Adaptive Onboarding Guidance Router.
 * Manages per-user and per-workspace guidance lifecycle states, suppression
 * timestamps, and safe resets without modifying any business data.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { OnboardingRepository } from '../../db/repositories/onboarding.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';

const GUIDANCE_ID_REGEX = /^[a-z0-9._-]{1,80}$/;

const UpsertOnboardingSchema = z.object({
  workspaceId: z.string().uuid().nullable().optional(),
  guidanceId: z.string().regex(GUIDANCE_ID_REGEX, 'Invalid guidanceId format'),
  guidanceVersion: z.number().int().min(1).max(1000).default(1),
  lifecycleStatus: z.enum([
    'not_seen',
    'shown',
    'dismissed',
    'skipped',
    'completed',
    'expired',
    'superseded',
  ]),
  firstShownAt: z.string().datetime({ offset: true }).nullable().optional(),
  lastShownAt: z.string().datetime({ offset: true }).nullable().optional(),
  completedAt: z.string().datetime({ offset: true }).nullable().optional(),
  dismissedAt: z.string().datetime({ offset: true }).nullable().optional(),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
});

const ResetOnboardingSchema = z.object({
  workspaceId: z.string().uuid().nullable().optional(),
});

async function assertWorkspaceAccess(
  workspaceRepo: WorkspaceRepository,
  workspaceId: string,
  userProfileId: string
): Promise<void> {
  const ws = await workspaceRepo.findById(workspaceId);
  if (!ws) {
    throw ApiError.notFound(`Workspace with ID ${workspaceId} not found`);
  }
  // Onboarding state is user-private. Require verified membership even for
  // public workspaces so no authenticated caller can target foreign tenants.
  const role = await workspaceRepo.getUserRoleInWorkspace(workspaceId, userProfileId);
  if (!role && ws.owner_id !== userProfileId) {
    throw ApiError.forbidden('You do not have access to this workspace');
  }
}

export function createOnboardingRouter(
  onboardingRepo: OnboardingRepository = new OnboardingRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // GET /api/onboarding?workspaceId=...
  router.get('/', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      let profileId = req.userProfileId;
      if (!profileId) {
        const created = await userProfileRepo.upsert({
          userId: req.user!.id,
          username: req.user!.login || req.user!.email?.split('@')[0],
        });
        profileId = created.id;
      }

      const workspaceId =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
          ? req.query.workspaceId.trim()
          : null;

      if (workspaceId) {
        const idCheck = z.string().uuid().safeParse(workspaceId);
        if (!idCheck.success) {
          throw ApiError.badRequest('Invalid workspaceId UUID');
        }
        await assertWorkspaceAccess(workspaceRepo, workspaceId, profileId);
      }

      const records = await onboardingRepo.listForUser(profileId, workspaceId);
      res.json({ success: true, records });
    } catch (err) {
      next(err);
    }
  });

  // PUT /api/onboarding
  router.put('/', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      let profileId = req.userProfileId;
      if (!profileId) {
        const created = await userProfileRepo.upsert({
          userId: req.user!.id,
          username: req.user!.login || req.user!.email?.split('@')[0],
        });
        profileId = created.id;
      }

      const parsed = UpsertOnboardingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid onboarding state payload', parsed.error.flatten());
      }

      const data = parsed.data;
      if (data.workspaceId) {
        await assertWorkspaceAccess(workspaceRepo, data.workspaceId, profileId);
      }

      const record = await onboardingRepo.upsert({
        userProfileId: profileId,
        workspaceId: data.workspaceId ?? null,
        guidanceId: data.guidanceId,
        guidanceVersion: data.guidanceVersion,
        lifecycleStatus: data.lifecycleStatus,
        firstShownAt: data.firstShownAt ?? null,
        lastShownAt: data.lastShownAt ?? null,
        completedAt: data.completedAt ?? null,
        dismissedAt: data.dismissedAt ?? null,
        expiresAt: data.expiresAt ?? null,
      });

      res.json({ success: true, record });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/onboarding/reset
  router.post('/reset', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      let profileId = req.userProfileId;
      if (!profileId) {
        const created = await userProfileRepo.upsert({
          userId: req.user!.id,
          username: req.user!.login || req.user!.email?.split('@')[0],
        });
        profileId = created.id;
      }

      const parsed = ResetOnboardingSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid reset payload', parsed.error.flatten());
      }

      const workspaceId = parsed.data.workspaceId ?? null;
      if (workspaceId) {
        await assertWorkspaceAccess(workspaceRepo, workspaceId, profileId);
      }

      const clearedCount = await onboardingRepo.resetForUser(profileId, workspaceId);
      res.json({ success: true, clearedCount });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
