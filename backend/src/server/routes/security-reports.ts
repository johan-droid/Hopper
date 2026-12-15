/**
 * Private Security Vulnerability Disclosure Router (`/api/security-reports`).
 *
 * Strictly segregated from ordinary feedback:
 *  - Details, messages, and attachments are encrypted at rest via AES-256-GCM.
 *  - Fails closed (HTTP 503) if `HOPPER_ENCRYPTION_KEY` is unconfigured.
 *  - Reporters cannot view other users' reports, modify original evidence/audit logs,
 *    or access `reviewer_internal` discussion notes.
 *  - Notifications omit vulnerability titles, reproduction steps, and PoCs.
 */

import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { sanitizePrototypeMiddleware } from '../middleware/request-hardening.js';
import { UUID_REGEX } from '../middleware/tenant-access.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import {
  SecurityEncryptionConfigError,
  SecurityReportRepository,
} from '../../db/repositories/security-report.repository.js';
import { NotificationsRepository } from '../../db/repositories/notifications.repository.js';
import { checkTenantRateLimit } from '../../queue/coordination.js';
import {
  AttachmentValidationError,
  validateBase64ImageAttachment,
} from '../../lib/feedback/attachment-validator.js';
import { hasSecurityReviewerAccess } from '../../lib/feedback/role-guards.js';

const SECURITY_CATEGORIES = [
  'broken_access_control',
  'authentication',
  'authorization_idor',
  'sql_injection',
  'xss',
  'ssrf',
  'information_disclosure',
  'cryptographic_weakness',
  'business_logic',
  'other',
] as const;

const SECURITY_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

const createSecurityReportSchema = z
  .object({
    title: z.string().trim().min(6, 'Title must be at least 6 characters').max(160),
    vulnerabilityCategory: z.enum(SECURITY_CATEGORIES),
    affectedComponent: z.string().trim().min(2, 'Affected component is required').max(200),
    severity: z.enum(SECURITY_SEVERITIES),
    description: z.string().trim().min(20, 'Please provide at least 20 characters describing the vulnerability').max(8000),
    reproductionSteps: z.string().trim().min(10, 'Reproduction steps must be at least 10 characters').max(8000),
    potentialImpact: z.string().trim().min(5, 'Potential impact description is required').max(4000),
    pocDescription: z.string().trim().max(8000).optional().nullable(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

const addMessageSchema = z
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

function translateCryptoError(err: unknown): never {
  if (err instanceof SecurityEncryptionConfigError) {
    throw new ApiError(503, 'SECURITY_STORAGE_UNCONFIGURED', err.message);
  }
  throw err;
}

export function createSecurityReportsRouter(
  secRepo: SecurityReportRepository = new SecurityReportRepository(),
  notifRepo: NotificationsRepository = new NotificationsRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
) {
  const router = express.Router();
  router.use(requireAuth(userProfileRepo));

  /**
   * POST /api/security-reports
   * Submit a confidential security vulnerability disclosure.
   */
  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');

      const rate = await checkTenantRateLimit(`sec_report:create:${req.userProfileId}`, 10, 3600);
      if (!rate.allowed) {
        res.setHeader('Retry-After', '3600');
        throw new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many security reports submitted. Try again later.');
      }

      const parsed = createSecurityReportSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid security disclosure payload', parsed.error.flatten());
      }
      const data = parsed.data;
      const headerIdemKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined;

      let result;
      try {
        result = await secRepo.createReport({
          reporterProfileId: req.userProfileId,
          idempotencyKey: data.idempotencyKey ?? headerIdemKey ?? null,
          title: data.title,
          vulnerabilityCategory: data.vulnerabilityCategory,
          affectedComponent: data.affectedComponent,
          severity: data.severity,
          details: {
            description: data.description,
            reproductionSteps: data.reproductionSteps,
            potentialImpact: data.potentialImpact,
            pocDescription: data.pocDescription ?? null,
          },
        });
      } catch (err) {
        translateCryptoError(err);
      }

      if (!result.duplicate) {
        // Notify ONLY authorized security reviewers using strictly generic metadata (never leak PoC/title).
        const reviewerIds = await notifRepo.listProfileIdsByRole('is_security_reviewer');
        await Promise.all(
          reviewerIds
            .filter((reviewerId) => reviewerId !== req.userProfileId)
            .map((reviewerId) =>
              notifRepo.create({
                recipientProfileId: reviewerId,
                kind: 'security_report_submitted',
                title: `New Security Disclosure: ${result.report.reference_id}`,
                body: `Severity: ${result.report.severity.toUpperCase()}. Open the restricted Security Inbox to review.`,
                linkRoute: `/admin/feedback?tab=security&id=${result.report.id}`,
                dedupeKey: `sec-new:${result.report.id}`,
              })
            )
        );
      }

      res.status(result.duplicate ? 200 : 201).json({
        success: true,
        duplicate: result.duplicate,
        report: result.report,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/security-reports
   * List only the authenticated reporter's own confidential disclosures.
   */
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');

      const querySchema = z
        .object({
          limit: z.coerce.number().int().min(1).max(50).optional(),
          offset: z.coerce.number().int().min(0).optional(),
        })
        .strict();
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid query parameters', parsed.error.flatten());
      }

      const result = await secRepo.listForReporter(req.userProfileId, parsed.data);
      res.json({
        success: true,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/security-reports/:id
   * View caller's own report & reporter_and_reviewers discussion (never reviewer_internal).
   */
  router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid security report ID');

      let detail;
      try {
        detail = await secRepo.getForReporterById(req.userProfileId, id);
      } catch (err) {
        translateCryptoError(err);
      }

      if (!detail) {
        throw ApiError.notFound('Security report not found');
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
   * POST /api/security-reports/:id/messages
   * Append a clarifying message from the original reporter (immutable log).
   */
  router.post('/:id/messages', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
      const id = String(req.params.id || '');
      if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid security report ID');

      const parsed = addMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid message payload', parsed.error.flatten());
      }

      let result;
      try {
        result = await secRepo.addReporterMessage(req.userProfileId, id, parsed.data.message);
      } catch (err) {
        translateCryptoError(err);
      }

      if (!result) {
        throw ApiError.notFound('Security report not found');
      }

      const reviewerIds = await notifRepo.listProfileIdsByRole('is_security_reviewer');
      await Promise.all(
        reviewerIds
          .filter((reviewerId) => reviewerId !== req.userProfileId)
          .map((reviewerId) =>
            notifRepo.create({
              recipientProfileId: reviewerId,
              kind: 'security_report_reply',
              title: `Security Disclosure Update: ${result.report.reference_id}`,
              body: `The reporter added a confidential update to ${result.report.reference_id}.`,
              linkRoute: `/admin/feedback?tab=security&id=${result.report.id}`,
              dedupeKey: `sec-msg:${result.message.id}`,
            })
          )
      );

      res.status(201).json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/security-reports/:id/attachments
   * Attach an encrypted PNG/JPEG/WEBP screenshot to the caller's own security report.
   */
  router.post(
    '/:id/attachments',
    express.json({ limit: '3mb' }),
    sanitizePrototypeMiddleware,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
        const id = String(req.params.id || '');
        if (!UUID_REGEX.test(id)) throw ApiError.badRequest('Invalid security report ID');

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
        let result;
        try {
          result = await secRepo.addAttachment({
            reportId: id,
            uploaderProfileId: req.userProfileId,
            isSecurityReviewer: hasSecurityReviewerAccess(profile, req.user?.id),
            storageKey: validated.storageKey,
            originalFilename: validated.originalFilename,
            detectedContentType: validated.detectedContentType,
            fileSize: validated.fileSize,
            buffer: validated.buffer,
          });
        } catch (err) {
          translateCryptoError(err);
        }

        if ('error' in result) {
          if (result.error === 'not_found') throw ApiError.notFound('Security report not found');
          if (result.error === 'forbidden') throw ApiError.forbidden('You cannot attach files to another user security report');
          throw ApiError.badRequest('Maximum of 5 attachments per security report reached');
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
   * GET /api/security-reports/:id/attachments/:attachmentId
   * Download decrypted screenshot (only reporter or authorized security reviewer).
   */
  router.get('/:id/attachments/:attachmentId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.userProfileId) throw ApiError.unauthorized('Authentication required');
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

      if (!attachment) {
        throw ApiError.notFound('Attachment not found');
      }

      if (attachment.reporter_profile_id !== req.userProfileId) {
        const profile = await userProfileRepo.findById(req.userProfileId);
        if (!hasSecurityReviewerAccess(profile, req.user?.id)) {
          throw ApiError.forbidden('Authorized security reviewer or original reporter privileges required');
        }
      }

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
