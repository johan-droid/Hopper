/**
 * User Feedback & Bug Reporting Router (`/api/feedback`).
 * Allows authenticated users to submit general feedback, bugs, feature requests,
 * improvements, and performance issues; view only their own submissions & public replies;
 * upload/download validated raster screenshots; and inspect platform capabilities.
 */

import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { sanitizePrototypeMiddleware } from '../middleware/request-hardening.js';
import { canAccessWorkspace, UUID_REGEX } from '../middleware/tenant-access.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { FeedbackRepository } from '../../db/repositories/feedback.repository.js';
import { NotificationsRepository } from '../../db/repositories/notifications.repository.js';
import { checkTenantRateLimit } from '../../queue/coordination.js';
import { sanitizeTelemetryPayload } from '../../lib/telemetry/event-recorder.js';
import {
  AttachmentValidationError,
  validateBase64ImageAttachment,
} from '../../lib/feedback/attachment-validator.js';
import {
  hasFeedbackAdminAccess,
  hasSecurityReviewerAccess,
} from '../../lib/feedback/role-guards.js';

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

const diagnosticContextSchema = z
  .object({
    appVersion: z.string().trim().max(64).optional(),
    browser: z.string().trim().max(120).optional(),
    os: z.string().trim().max(120).optional(),
    route: z.string().trim().max(240).optional(),
    timestamp: z.string().trim().max(64).optional(),
    requestId: z.string().trim().max(120).optional(),
    workspaceId: z.string().uuid().optional().nullable(),
  })
  .strict();

const createFeedbackSchema = z
  .object({
    category: z.enum(FEEDBACK_CATEGORIES),
    title: z.string().trim().min(4, 'Title must be at least 4 characters').max(160),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(5000),
    priority: z.enum(FEEDBACK_PRIORITIES).optional(),
    workspaceId: z.string().uuid().optional().nullable(),
    affectedRoute: z.string().trim().max(240).optional().nullable(),
    stepsToReproduce: z.string().trim().max(4000).optional().nullable(),
    expectedBehavior: z.string().trim().max(2000).optional().nullable(),
    actualBehavior: z.string().trim().max(2000).optional().nullable(),
    problemStatement: z.string().trim().max(3000).optional().nullable(),
    diagnosticContext: diagnosticContextSchema.optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

const addUserMessageSchema = z
  .object({
    message: z.string().trim().min(1, 'Message cannot be empty').max(4000),
  })
  .strict();

const uploadAttachmentSchema = z
  .object({
    filename: z.string().trim().min(1).max(200),
    contentBase64: z.string().min(1),
  })
  .strict();

export function createFeedbackRouter(
  feedbackRepo: FeedbackRepository = new FeedbackRepository(),
  notifRepo: NotificationsRepository = new NotificationsRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
) {
  const router = express.Router();
  router.use(requireAuth(userProfileRepo));

  /**
   * GET /api/feedback/capabilities
   * Exposes platform role capabilities for Feedback Admin & Security Reviewer portals.
   */
  router.get('/capabilities', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profile = req.userProfileId
        ? await userProfileRepo.findById(req.userProfileId)
        : null;
      res.json({
        success: true,
        capabilities: {
          isFeedbackAdmin: hasFeedbackAdminAccess(profile, req.user?.id),
          isSecurityReviewer: hasSecurityReviewerAccess(profile, req.user?.id),
          securityStorageConfigured: Boolean(process.env.HOPPER_ENCRYPTION_KEY?.trim()),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/feedback
   * Create a new feedback submission or bug report (idempotent via Idempotency-Key).
   */
  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');

      const rate = await checkTenantRateLimit(`feedback:create:${req.userProfileId}`, 25, 3600);
      if (!rate.allowed) {
        res.setHeader('Retry-After', '3600');
        throw new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many feedback submissions. Try again later.');
      }

      if (req.body && req.body.category === 'security_report') {
        throw ApiError.badRequest(
          'Security vulnerability disclosures must be submitted via the private security disclosure endpoint (/api/security-reports).'
        );
      }

      const parsed = createFeedbackSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid feedback submission payload', parsed.error.flatten());
      }
      const data = parsed.data;

      if (data.workspaceId) {
        const hasAccess = await canAccessWorkspace(workspaceRepo, data.workspaceId, req.userProfileId);
        if (!hasAccess) {
          throw ApiError.forbidden('You do not have access to the specified workspace');
        }
      }

      const headerIdemKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined;
      const sanitizedDiagnostics = data.diagnosticContext
        ? (sanitizeTelemetryPayload(data.diagnosticContext) as Record<string, unknown>)
        : {};

      const { submission, duplicate } = await feedbackRepo.createSubmission({
        userProfileId: req.userProfileId,
        workspaceId: data.workspaceId ?? null,
        idempotencyKey: data.idempotencyKey ?? headerIdemKey ?? null,
        category: data.category,
        title: data.title,
        description: data.description,
        priority: data.priority ?? 'medium',
        affectedRoute: data.affectedRoute ?? null,
        stepsToReproduce: data.stepsToReproduce ?? null,
        expectedBehavior: data.expectedBehavior ?? null,
        actualBehavior: data.actualBehavior ?? null,
        problemStatement: data.problemStatement ?? null,
        diagnosticContext: sanitizedDiagnostics,
      });

      if (!duplicate) {
        const adminIds = await notifRepo.listProfileIdsByRole('is_feedback_admin');
        await Promise.all(
          adminIds
            .filter((adminId) => adminId !== req.userProfileId)
            .map((adminId) =>
              notifRepo.create({
                recipientProfileId: adminId,
                kind: 'feedback_submitted',
                title: `New ${submission.category.replace('_', ' ')}: ${submission.reference_id}`,
                body: submission.title.slice(0, 140),
                linkRoute: `/admin/feedback?id=${submission.id}`,
                dedupeKey: `fb-new:${submission.id}`,
              })
            )
        );
      }

      res.status(duplicate ? 200 : 201).json({
        success: true,
        duplicate,
        submission,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/feedback
   * List authenticated caller's own feedback submissions.
   */
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');

      const querySchema = z
        .object({
          status: z.enum(FEEDBACK_STATUSES).optional(),
          category: z.enum(FEEDBACK_CATEGORIES).optional(),
          limit: z.coerce.number().int().min(1).max(50).optional(),
          offset: z.coerce.number().int().min(0).optional(),
        })
        .strict();

      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid query parameters', parsed.error.flatten());
      }

      const result = await feedbackRepo.listForUser(req.userProfileId, parsed.data);
      res.json({
        success: true,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/feedback/:id
   * View caller's own submission, public messages, attachments metadata, and status timeline.
   */
  router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid feedback ID');

      const detail = await feedbackRepo.getForUserById(req.userProfileId, id);
      if (!detail) {
        throw ApiError.notFound('Feedback submission not found');
      }

      res.json({
        success: true,
        ...detail,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/feedback/:id/messages
   * Submitter adds a public clarification reply to their own submission.
   */
  router.post('/:id/messages', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid feedback ID');

      const rate = await checkTenantRateLimit(`feedback:reply:${req.userProfileId}`, 40, 3600);
      if (!rate.allowed) {
        res.setHeader('Retry-After', '3600');
        throw new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many messages sent. Try again later.');
      }

      const parsed = addUserMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid message payload', parsed.error.flatten());
      }

      const result = await feedbackRepo.addUserMessage(req.userProfileId, id, parsed.data.message);
      if (!result) {
        throw ApiError.notFound('Feedback submission not found');
      }

      if (result.submission.assigned_admin_id && result.submission.assigned_admin_id !== req.userProfileId) {
        await notifRepo.create({
          recipientProfileId: result.submission.assigned_admin_id,
          kind: 'feedback_user_reply',
          title: `User replied on ${result.submission.reference_id}`,
          body: `${result.submission.title.slice(0, 120)} has a new clarification message.`,
          linkRoute: `/admin/feedback?id=${result.submission.id}`,
          dedupeKey: `fb-reply:${result.message.id}`,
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

  /**
   * POST /api/feedback/:id/attachments
   * Upload a PNG/JPEG/WEBP attachment (verified via binary magic bytes, max 2 MB).
   */
  router.post(
    '/:id/attachments',
    express.json({ limit: '3mb' }),
    sanitizePrototypeMiddleware,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
        const id = String(req.params.id || '');
        if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid feedback ID');

        const parsed = uploadAttachmentSchema.safeParse(req.body);
        if (!parsed.success) {
          throw ApiError.badRequest('Invalid attachment payload', parsed.error.flatten());
        }

        let validated;
        try {
          validated = validateBase64ImageAttachment(parsed.data);
        } catch (err) {
          if (err instanceof AttachmentValidationError) {
            throw new ApiError(
              err.statusCode,
              err.statusCode === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_ATTACHMENT',
              err.message
            );
          }
          throw err;
        }

        const profile = await userProfileRepo.findById(req.userProfileId);
        const result = await feedbackRepo.addAttachment({
          submissionId: id,
          uploaderProfileId: req.userProfileId,
          isFeedbackAdmin: hasFeedbackAdminAccess(profile, req.user?.id),
          storageKey: validated.storageKey,
          originalFilename: validated.originalFilename,
          detectedContentType: validated.detectedContentType,
          fileSize: validated.fileSize,
          content: validated.buffer,
        });

        if ('error' in result) {
          if (result.error === 'not_found') throw ApiError.notFound('Feedback submission not found');
          if (result.error === 'forbidden') throw ApiError.forbidden('You cannot upload attachments to another user submission');
          throw ApiError.badRequest('Maximum of 5 attachments per submission reached');
        }

        res.status(201).json({
          success: true,
          attachment: result.attachment,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * GET /api/feedback/:id/attachments/:attachmentId
   * Private attachment download (owner OR platform Feedback Admin only).
   */
  router.get('/:id/attachments/:attachmentId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      const attachmentId = String(req.params.attachmentId || '');
      if (!UUID_REGEX.test(id) || !UUID_REGEX.test(attachmentId)) {
        throw ApiError.badRequest('Invalid identifier');
      }

      const attachment = await feedbackRepo.getAttachmentBinary(id, attachmentId);
      if (!attachment) {
        throw ApiError.notFound('Attachment not found');
      }

      if (attachment.submission_owner_id !== req.userProfileId) {
        const profile = await userProfileRepo.findById(req.userProfileId);
        if (!hasFeedbackAdminAccess(profile, req.user?.id)) {
          throw ApiError.forbidden('You are not authorized to access this attachment');
        }
      }

      res.setHeader('Content-Type', attachment.detected_content_type);
      res.setHeader('Content-Length', String(attachment.file_size));
      res.setHeader('Content-Disposition', `attachment; filename="${attachment.original_filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(attachment.content);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
