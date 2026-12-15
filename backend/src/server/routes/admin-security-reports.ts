/**
 * Confidential Security Disclosures Administration Router (`/api/admin/security-reports`).
 * Strictly gated to explicit platform Security Reviewers (`requireSecurityReviewer`).
 * General feedback admins AND ordinary workspace admins receive HTTP 403.
 */

import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { UUID_REGEX } from '../middleware/tenant-access.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import {
  SecurityEncryptionConfigError,
  SecurityReportRepository,
} from '../../db/repositories/security-report.repository.js';
import { NotificationsRepository } from '../../db/repositories/notifications.repository.js';
import { requireSecurityReviewer } from '../../lib/feedback/role-guards.js';

const SECURITY_STATUSES = [
  'submitted',
  'triaging',
  'confirmed',
  'remediating',
  'resolved',
  'closed',
  'invalid',
] as const;

const SECURITY_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

const listQuerySchema = z
  .object({
    status: z.enum(SECURITY_STATUSES).optional(),
    severity: z.enum(SECURITY_SEVERITIES).optional(),
    search: z.string().trim().max(120).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  })
  .strict();

const updateTriageSchema = z
  .object({
    status: z.enum(SECURITY_STATUSES).optional(),
    severity: z.enum(SECURITY_SEVERITIES).optional(),
    assignedReviewerId: z.string().uuid().optional().nullable(),
    remediationNotes: z.string().trim().max(4000).optional().nullable(),
  })
  .strict();

const addReviewerMessageSchema = z
  .object({
    message: z.string().trim().min(1, 'Message cannot be empty').max(4000),
    visibility: z.enum(['reporter_and_reviewers', 'reviewer_internal']),
  })
  .strict();

function translateCryptoError(err: unknown): never {
  if (err instanceof SecurityEncryptionConfigError) {
    throw new ApiError(503, 'SECURITY_STORAGE_UNCONFIGURED', err.message);
  }
  throw err;
}

export function createAdminSecurityReportsRouter(
  secRepo: SecurityReportRepository = new SecurityReportRepository(),
  notifRepo: NotificationsRepository = new NotificationsRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
) {
  const router = express.Router();
  router.use(requireAuth(userProfileRepo));
  router.use(requireSecurityReviewer(userProfileRepo));

  /**
   * GET /api/admin/security-reports
   * List confidential vulnerability disclosures (metadata summaries only).
   */
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = listQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid filter parameters', parsed.error.flatten());
      }
      const result = await secRepo.listReviewerInbox(parsed.data);
      res.json({
        success: true,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/admin/security-reports/:id
   * Decrypts vulnerability details, messages, attachments meta, and audit trail;
   * records a restricted access audit event (`security_report.viewed`).
   */
  router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid security report ID');

      let detail;
      try {
        detail = await secRepo.getReviewerDetail(id, req.userProfileId);
      } catch (err) {
        translateCryptoError(err);
      }

      if (!detail) throw ApiError.notFound('Security report not found');

      res.json({
        success: true,
        ...detail,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/admin/security-reports/:id
   * Update triage status, severity, reviewer assignment, or remediation notes.
   */
  router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid security report ID');

      const parsed = updateTriageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid security triage update payload', parsed.error.flatten());
      }

      if (parsed.data.assignedReviewerId) {
        const assignee = await userProfileRepo.findById(parsed.data.assignedReviewerId);
        if (!assignee) {
          throw ApiError.badRequest('Assigned security reviewer profile does not exist');
        }
      }

      const updated = await secRepo.updateReviewerTriage(id, req.userProfileId, parsed.data);
      if (!updated) throw ApiError.notFound('Security report not found');

      if (
        updated.newStatus !== updated.previousStatus &&
        updated.report.reporter_profile_id !== req.userProfileId
      ) {
        // Strictly generic notification — never leak vulnerability or remediation details.
        await notifRepo.create({
          recipientProfileId: updated.report.reporter_profile_id,
          kind: 'security_report_status_changed',
          title: `Security Disclosure ${updated.report.reference_id} Updated`,
          body: `Your confidential report moved to status "${updated.newStatus}". Open Hopper Feedback Center to view details.`,
          linkRoute: `/dashboard/feedback?tab=security&id=${updated.report.id}`,
          dedupeKey: `sec-status:${updated.report.id}:${updated.newStatus}:${Date.now()}`,
        });
      }

      res.json({
        success: true,
        report: updated.report,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/admin/security-reports/:id/messages
   * Post encrypted discussion note (`reporter_and_reviewers` or `reviewer_internal`).
   */
  router.post('/:id/messages', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid security report ID');

      const parsed = addReviewerMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid message payload', parsed.error.flatten());
      }

      let result;
      try {
        result = await secRepo.addReviewerMessage(id, req.userProfileId, parsed.data);
      } catch (err) {
        translateCryptoError(err);
      }

      if (!result) throw ApiError.notFound('Security report not found');

      if (
        parsed.data.visibility === 'reporter_and_reviewers' &&
        result.report.reporter_profile_id !== req.userProfileId
      ) {
        await notifRepo.create({
          recipientProfileId: result.report.reporter_profile_id,
          kind: 'security_report_reply',
          title: `Security Team Response: ${result.report.reference_id}`,
          body: 'The Hopper Security team posted a confidential update on your disclosure.',
          linkRoute: `/dashboard/feedback?tab=security&id=${result.report.id}`,
          dedupeKey: `sec-reply:${result.message.id}`,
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
   * GET /api/admin/security-reports/:id/attachments/:attachmentId
   * Download decrypted evidence attachment for security reviewers.
   */
  router.get('/:id/attachments/:attachmentId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id || '');
      const attachmentId = String(req.params.attachmentId || '');
      if (!UUID_REGEX.test(id) || !UUID_REGEX.test(attachmentId)) {
        throw ApiError.badRequest('Invalid identifier');
      }

      let attachment;
      try {
        attachment = await secRepo.getDecryptedAttachment(id, attachmentId);
      } catch (err) {
        translateCryptoError(err);
      }

      if (!attachment) throw ApiError.notFound('Attachment not found');

      res.setHeader('Content-Type', attachment.detected_content_type);
      res.setHeader('Content-Length', String(attachment.file_size));
      res.setHeader('Content-Disposition', `attachment; filename="${attachment.original_filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(attachment.buffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
