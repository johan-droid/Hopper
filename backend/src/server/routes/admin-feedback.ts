/**
 * Feedback Administration Router (`/api/admin/feedback`).
 * Strictly gated to platform Feedback Admins (`requireFeedbackAdmin`);
 * ordinary workspace admins receive HTTP 403. Zero access to `security_reports`.
 */

import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { UUID_REGEX } from '../middleware/tenant-access.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { FeedbackRepository } from '../../db/repositories/feedback.repository.js';
import { NotificationsRepository } from '../../db/repositories/notifications.repository.js';
import { requireFeedbackAdmin } from '../../lib/feedback/role-guards.js';

const FEEDBACK_CATEGORIES = [
  'bug_report',
  'feature_request',
  'general_feedback',
  'improvement',
  'performance',
] as const;

const FEEDBACK_STATUSES = [
  'submitted',
  'under_review',
  'planned',
  'in_progress',
  'awaiting_user',
  'resolved',
  'closed',
  'declined',
] as const;

const FEEDBACK_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;

const listAdminQuerySchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    category: z.enum(FEEDBACK_CATEGORIES).optional(),
    status: z.enum(FEEDBACK_STATUSES).optional(),
    priority: z.enum(FEEDBACK_PRIORITIES).optional(),
    assignedAdminId: z.string().uuid().optional(),
    dateFrom: z.string().datetime().optional(),
    dateTo: z.string().datetime().optional(),
    sort: z.enum(['newest', 'oldest', 'priority', 'updated']).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  })
  .strict();

const updateTriageSchema = z
  .object({
    status: z.enum(FEEDBACK_STATUSES).optional(),
    priority: z.enum(FEEDBACK_PRIORITIES).optional(),
    assignedAdminId: z.string().uuid().optional().nullable(),
    duplicateOfId: z.string().uuid().optional().nullable(),
    relatedSubmissionIds: z.array(z.string().uuid()).max(20).optional(),
  })
  .strict();

const assignSchema = z
  .object({
    assignedAdminId: z.string().uuid().nullable(),
  })
  .strict();

const addAdminMessageSchema = z
  .object({
    message: z.string().trim().min(1, 'Message cannot be empty').max(4000),
    visibility: z.enum(['public', 'internal_note']),
  })
  .strict();

export function createAdminFeedbackRouter(
  feedbackRepo: FeedbackRepository = new FeedbackRepository(),
  notifRepo: NotificationsRepository = new NotificationsRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
) {
  const router = express.Router();
  router.use(requireAuth(userProfileRepo));
  router.use(requireFeedbackAdmin(userProfileRepo));

  /**
   * GET /api/admin/feedback/analytics
   * Ordinary feedback KPIs & volume trends (strictly excludes confidential security_reports).
   */
  router.get('/analytics', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const analytics = await feedbackRepo.getAnalytics();
      res.json({
        success: true,
        analytics,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/admin/feedback
   * Paginated, searchable, filterable admin feedback inbox.
   */
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = listAdminQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid filter parameters', parsed.error.flatten());
      }
      const result = await feedbackRepo.listAdminInbox(parsed.data);
      res.json({
        success: true,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/admin/feedback/:id
   * Full submission details including diagnostic context, internal_notes, assignments, and audit events.
   */
  router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid feedback ID');

      const detail = await feedbackRepo.getAdminDetail(id);
      if (!detail) throw ApiError.notFound('Feedback submission not found');

      res.json({
        success: true,
        ...detail,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/admin/feedback/:id
   * Update status, priority, assignment, duplicate_of, or related submissions.
   */
  router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid feedback ID');

      const parsed = updateTriageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid triage update payload', parsed.error.flatten());
      }

      if (parsed.data.assignedAdminId) {
        const assignee = await userProfileRepo.findById(parsed.data.assignedAdminId);
        if (!assignee) {
          throw ApiError.badRequest('Assigned administrator profile does not exist');
        }
      }

      let updated;
      try {
        updated = await feedbackRepo.updateAdminTriage(id, req.userProfileId, parsed.data);
      } catch (err) {
        if (err instanceof Error && (err.message.includes('duplicate') || err.message.includes('Duplicate'))) {
          throw ApiError.badRequest(err.message);
        }
        throw err;
      }

      if (!updated) throw ApiError.notFound('Feedback submission not found');

      if (
        updated.newStatus !== updated.previousStatus &&
        updated.submission.user_profile_id !== req.userProfileId
      ) {
        await notifRepo.create({
          recipientProfileId: updated.submission.user_profile_id,
          kind: 'feedback_status_changed',
          title: `Feedback ${updated.submission.reference_id} updated`,
          body: `Status changed from ${updated.previousStatus.replace('_', ' ')} to ${updated.newStatus.replace('_', ' ')}.`,
          linkRoute: `/dashboard/feedback?id=${updated.submission.id}`,
          dedupeKey: `fb-status:${updated.submission.id}:${updated.newStatus}:${Date.now()}`,
        });
      }

      if (
        parsed.data.assignedAdminId &&
        parsed.data.assignedAdminId !== req.userProfileId
      ) {
        await notifRepo.create({
          recipientProfileId: parsed.data.assignedAdminId,
          kind: 'feedback_assigned',
          title: `Assigned to ${updated.submission.reference_id}`,
          body: updated.submission.title.slice(0, 140),
          linkRoute: `/admin/feedback?id=${updated.submission.id}`,
          dedupeKey: `fb-assign:${updated.submission.id}:${parsed.data.assignedAdminId}`,
        });
      }

      res.json({
        success: true,
        submission: updated.submission,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/admin/feedback/:id/assign
   * Assign or unassign a feedback submission.
   */
  router.post('/:id/assign', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid feedback ID');

      const parsed = assignSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid assignment payload', parsed.error.flatten());
      }

      if (parsed.data.assignedAdminId) {
        const assignee = await userProfileRepo.findById(parsed.data.assignedAdminId);
        if (!assignee) {
          throw ApiError.badRequest('Assigned administrator profile does not exist');
        }
      }

      const updated = await feedbackRepo.updateAdminTriage(id, req.userProfileId, {
        assignedAdminId: parsed.data.assignedAdminId,
      });
      if (!updated) throw ApiError.notFound('Feedback submission not found');

      if (parsed.data.assignedAdminId && parsed.data.assignedAdminId !== req.userProfileId) {
        await notifRepo.create({
          recipientProfileId: parsed.data.assignedAdminId,
          kind: 'feedback_assigned',
          title: `Assigned to ${updated.submission.reference_id}`,
          body: updated.submission.title.slice(0, 140),
          linkRoute: `/admin/feedback?id=${updated.submission.id}`,
          dedupeKey: `fb-assign:${updated.submission.id}:${parsed.data.assignedAdminId}`,
        });
      }

      res.json({
        success: true,
        submission: updated.submission,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/admin/feedback/:id/messages
   * Post either a `public` reply (visible to & notifies submitter) or a strictly
   * private `internal_note` (never visible to or notified to submitter).
   */
  router.post('/:id/messages', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid feedback ID');

      const parsed = addAdminMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid message payload', parsed.error.flatten());
      }

      const result = await feedbackRepo.addAdminMessage(id, req.userProfileId, parsed.data);
      if (!result) throw ApiError.notFound('Feedback submission not found');

      // Critical invariant: ONLY notify submitter for 'public' replies, NEVER for 'internal_note'.
      if (
        parsed.data.visibility === 'public' &&
        result.submission.user_profile_id !== req.userProfileId
      ) {
        await notifRepo.create({
          recipientProfileId: result.submission.user_profile_id,
          kind: 'feedback_admin_reply',
          title: `Response on ${result.submission.reference_id}`,
          body: `The Hopper team posted an update on "${result.submission.title.slice(0, 90)}".`,
          linkRoute: `/dashboard/feedback?id=${result.submission.id}`,
          dedupeKey: `fb-pubmsg:${result.message.id}`,
        });
      }

      res.status(201).json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
