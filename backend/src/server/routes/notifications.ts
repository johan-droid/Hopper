/**
 * In-App Notifications Router (`/api/notifications`).
 * Strictly user-scoped via `req.userProfileId` for listing, marking individual items read,
 * and marking all unread notifications read.
 */

import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { UUID_REGEX } from '../middleware/tenant-access.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { NotificationsRepository } from '../../db/repositories/notifications.repository.js';

export function createNotificationsRouter(
  notifRepo: NotificationsRepository = new NotificationsRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
) {
  const router = express.Router();
  router.use(requireAuth(userProfileRepo));

  /**
   * GET /api/notifications
   */
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');

      const querySchema = z
        .object({
          unreadOnly: z
            .enum(['true', 'false'])
            .transform((v) => v === 'true')
            .optional(),
          limit: z.coerce.number().int().min(1).max(50).optional(),
        })
        .strict();

      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid query parameters', parsed.error.flatten());
      }

      const result = await notifRepo.listForUser(req.userProfileId, parsed.data);
      res.json({
        success: true,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/notifications/:id/read
   */
  router.patch('/:id/read', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid notification ID');

      const notification = await notifRepo.markRead(req.userProfileId, id);
      if (!notification) {
        throw ApiError.notFound('Notification not found');
      }

      res.json({
        success: true,
        notification,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/notifications/read-all
   */
  router.post('/read-all', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const updated = await notifRepo.markAllRead(req.userProfileId);
      res.json({
        success: true,
        updated,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
