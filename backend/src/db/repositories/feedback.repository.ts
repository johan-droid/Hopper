/**
 * Feedback Submission, Triage, Attachment, and Analytics Repository.
 * Strictly isolated from confidential security_reports; enforces owner scoping,
 * idempotency, public vs internal_note message filtering, and audit logging.
 */

import crypto from 'node:crypto';
import { DatabaseExecutor, getDatabaseExecutor, withTransaction } from '../client.js';

export type FeedbackCategory =
  | 'bug_report'
  | 'feature_request'
  | 'general_feedback'
  | 'improvement'
  | 'performance';

export type FeedbackStatus =
  | 'submitted'
  | 'under_review'
  | 'planned'
  | 'in_progress'
  | 'awaiting_user'
  | 'resolved'
  | 'closed'
  | 'declined';

export type FeedbackPriority = 'low' | 'medium' | 'high' | 'critical';
export type FeedbackMessageVisibility = 'public' | 'internal_note';

export interface FeedbackSubmissionRow {
  id: string;
  reference_id: string;
  user_profile_id: string;
  workspace_id: string | null;
  category: FeedbackCategory;
  title: string;
  description: string;
  status: FeedbackStatus;
  priority: FeedbackPriority;
  affected_route: string | null;
  steps_to_reproduce: string | null;
  expected_behavior: string | null;
  actual_behavior: string | null;
  problem_statement: string | null;
  diagnostic_context: Record<string, unknown>;
  assigned_admin_id: string | null;
  duplicate_of_id: string | null;
  related_submission_ids: string[];
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  submitter_username?: string | null;
  submitter_email?: string | null;
  assigned_admin_username?: string | null;
  public_message_count?: number;
  total_message_count?: number;
  attachment_count?: number;
  has_admin_response?: boolean;
}

export interface FeedbackMessageRow {
  id: string;
  submission_id: string;
  author_profile_id: string | null;
  author_username?: string | null;
  message: string;
  visibility: FeedbackMessageVisibility;
  created_at: string;
}

export interface FeedbackAttachmentMeta {
  id: string;
  submission_id: string;
  uploader_profile_id: string | null;
  original_filename: string;
  detected_content_type: 'image/png' | 'image/jpeg' | 'image/webp';
  file_size: number;
  created_at: string;
}

export interface FeedbackAttachmentBinary extends FeedbackAttachmentMeta {
  storage_key: string;
  content: Buffer;
  submission_owner_id: string;
}

export interface FeedbackStatusHistoryRow {
  id: string;
  submission_id: string;
  previous_status: string | null;
  new_status: string;
  changed_by_profile_id: string | null;
  changed_by_username?: string | null;
  created_at: string;
}

export interface FeedbackAssignmentRow {
  id: string;
  submission_id: string;
  assigned_to_profile_id: string | null;
  assigned_to_username?: string | null;
  assigned_by_profile_id: string | null;
  assigned_at: string;
}

export interface FeedbackAuditEventRow {
  id: string;
  actor_profile_id: string | null;
  actor_username?: string | null;
  resource_type: 'feedback_submission' | 'security_report';
  resource_id: string;
  action: string;
  safe_metadata: Record<string, unknown>;
  created_at: string;
}

export interface FeedbackAnalytics {
  totalSubmissions: number;
  newSubmissions: number;
  underReviewSubmissions: number;
  openBugReports: number;
  featureRequests: number;
  resolvedSubmissions: number;
  avgResolutionHours: number | null;
  byCategory: Array<{ category: string; count: number }>;
  byStatus: Array<{ status: string; count: number }>;
  volumeLast14Days: Array<{ day: string; count: number }>;
}

const MAX_ATTACHMENTS_PER_SUBMISSION = 5;

function generateFeedbackReferenceId(): string {
  return `HP-FB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function scopedIdempotencyKey(userProfileId: string, rawKey?: string | null): string | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  return `${userProfileId}:${trimmed.slice(0, 128)}`;
}

function toUserProjection(row: FeedbackSubmissionRow): Omit<FeedbackSubmissionRow, 'assigned_admin_id' | 'assigned_admin_username' | 'total_message_count'> {
  const {
    assigned_admin_id: _assignedAdminId,
    assigned_admin_username: _assignedAdminUsername,
    total_message_count: _totalMsgCount,
    ...publicFields
  } = row;
  return publicFields;
}

export class FeedbackRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async createSubmission(input: {
    userProfileId: string;
    workspaceId?: string | null;
    idempotencyKey?: string | null;
    category: FeedbackCategory;
    title: string;
    description: string;
    priority?: FeedbackPriority;
    affectedRoute?: string | null;
    stepsToReproduce?: string | null;
    expectedBehavior?: string | null;
    actualBehavior?: string | null;
    problemStatement?: string | null;
    diagnosticContext?: Record<string, unknown>;
  }): Promise<{ submission: ReturnType<typeof toUserProjection>; duplicate: boolean }> {
    const scopedKey = scopedIdempotencyKey(input.userProfileId, input.idempotencyKey);

    return withTransaction(async (tx) => {
      if (scopedKey) {
        const existing = await tx.query<FeedbackSubmissionRow>(
          `SELECT * FROM feedback_submissions WHERE idempotency_key = $1`,
          [scopedKey]
        );
        if (existing.rows[0]) {
          return { submission: toUserProjection(existing.rows[0]), duplicate: true };
        }
      }

      const refId = generateFeedbackReferenceId();
      const inserted = await tx.query<FeedbackSubmissionRow>(
        `INSERT INTO feedback_submissions (
           reference_id, idempotency_key, user_profile_id, workspace_id,
           category, title, description, status, priority,
           affected_route, steps_to_reproduce, expected_behavior,
           actual_behavior, problem_statement, diagnostic_context
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'submitted', $8, $9, $10, $11, $12, $13, $14::jsonb)
         RETURNING *`,
        [
          refId,
          scopedKey,
          input.userProfileId,
          input.workspaceId || null,
          input.category,
          input.title,
          input.description,
          input.priority || 'medium',
          input.affectedRoute || null,
          input.stepsToReproduce || null,
          input.expectedBehavior || null,
          input.actualBehavior || null,
          input.problemStatement || null,
          JSON.stringify(input.diagnosticContext || {}),
        ]
      );

      const submission = inserted.rows[0];

      await tx.query(
        `INSERT INTO feedback_status_history (submission_id, previous_status, new_status, changed_by_profile_id)
         VALUES ($1, NULL, 'submitted', $2)`,
        [submission.id, input.userProfileId]
      );

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'feedback_submission', $2, 'submission.created', $3::jsonb)`,
        [
          input.userProfileId,
          submission.id,
          JSON.stringify({ category: submission.category, priority: submission.priority }),
        ]
      );

      return { submission: toUserProjection(submission), duplicate: false };
    });
  }

  async listForUser(
    userProfileId: string,
    options: { status?: FeedbackStatus; category?: FeedbackCategory; limit?: number; offset?: number } = {}
  ): Promise<{ submissions: Array<ReturnType<typeof toUserProjection>>; total: number }> {
    const limit = Math.min(50, Math.max(1, options.limit ?? 20));
    const offset = Math.max(0, options.offset ?? 0);
    const params: unknown[] = [userProfileId];
    const conditions = ['f.user_profile_id = $1'];

    if (options.status) {
      params.push(options.status);
      conditions.push(`f.status = $${params.length}`);
    }
    if (options.category) {
      params.push(options.category);
      conditions.push(`f.category = $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');
    const countRes = await this.db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM feedback_submissions f WHERE ${whereClause}`,
      params
    );

    const listParams = [...params, limit, offset];
    const rowsRes = await this.db.query<FeedbackSubmissionRow>(
      `SELECT f.*,
              COALESCE(msg_agg.public_count, 0)::int AS public_message_count,
              COALESCE(msg_agg.has_admin_reply, false) AS has_admin_response,
              COALESCE(att_agg.att_count, 0)::int AS attachment_count
       FROM feedback_submissions f
       LEFT JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE m.visibility = 'public') AS public_count,
                BOOL_OR(m.visibility = 'public' AND m.author_profile_id IS DISTINCT FROM f.user_profile_id) AS has_admin_reply
         FROM feedback_messages m
         WHERE m.submission_id = f.id
       ) msg_agg ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS att_count
         FROM feedback_attachments a
         WHERE a.submission_id = f.id
       ) att_agg ON true
       WHERE ${whereClause}
       ORDER BY f.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      submissions: rowsRes.rows.map(toUserProjection),
      total: Number(countRes.rows[0]?.total || 0),
    };
  }

  async getForUserById(
    userProfileId: string,
    submissionId: string
  ): Promise<{
    submission: ReturnType<typeof toUserProjection>;
    messages: FeedbackMessageRow[];
    attachments: FeedbackAttachmentMeta[];
    statusHistory: FeedbackStatusHistoryRow[];
  } | null> {
    const subRes = await this.db.query<FeedbackSubmissionRow>(
      `SELECT f.* FROM feedback_submissions f
       WHERE f.id = $1 AND f.user_profile_id = $2`,
      [submissionId, userProfileId]
    );
    const sub = subRes.rows[0];
    if (!sub) return null;

    const [msgRes, attRes, histRes] = await Promise.all([
      // Strictly ONLY 'public' visibility messages ever leave the DB for users.
      this.db.query<FeedbackMessageRow>(
        `SELECT m.id, m.submission_id, m.author_profile_id, up.username AS author_username,
                m.message, m.visibility, m.created_at
         FROM feedback_messages m
         LEFT JOIN user_profiles up ON up.id = m.author_profile_id
         WHERE m.submission_id = $1 AND m.visibility = 'public'
         ORDER BY m.created_at ASC`,
        [submissionId]
      ),
      this.db.query<FeedbackAttachmentMeta>(
        `SELECT id, submission_id, uploader_profile_id, original_filename,
                detected_content_type, file_size, created_at
         FROM feedback_attachments
         WHERE submission_id = $1
         ORDER BY created_at ASC`,
        [submissionId]
      ),
      this.db.query<FeedbackStatusHistoryRow>(
        `SELECT h.id, h.submission_id, h.previous_status, h.new_status, h.created_at
         FROM feedback_status_history h
         WHERE h.submission_id = $1
         ORDER BY h.created_at ASC`,
        [submissionId]
      ),
    ]);

    return {
      submission: toUserProjection(sub),
      messages: msgRes.rows,
      attachments: attRes.rows,
      statusHistory: histRes.rows,
    };
  }

  async addUserMessage(
    userProfileId: string,
    submissionId: string,
    messageText: string
  ): Promise<{ message: FeedbackMessageRow; submission: FeedbackSubmissionRow } | null> {
    return withTransaction(async (tx) => {
      const ownerRes = await tx.query<FeedbackSubmissionRow>(
        `SELECT * FROM feedback_submissions WHERE id = $1 AND user_profile_id = $2`,
        [submissionId, userProfileId]
      );
      const sub = ownerRes.rows[0];
      if (!sub) return null;

      const msgRes = await tx.query<FeedbackMessageRow>(
        `INSERT INTO feedback_messages (submission_id, author_profile_id, message, visibility)
         VALUES ($1, $2, $3, 'public')
         RETURNING *`,
        [submissionId, userProfileId, messageText]
      );

      await tx.query(
        `UPDATE feedback_submissions SET updated_at = NOW() WHERE id = $1`,
        [submissionId]
      );

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'feedback_submission', $2, 'message.user_replied', '{}'::jsonb)`,
        [userProfileId, submissionId]
      );

      return { message: msgRes.rows[0], submission: sub };
    });
  }

  async addAttachment(input: {
    submissionId: string;
    uploaderProfileId: string;
    isFeedbackAdmin: boolean;
    storageKey: string;
    originalFilename: string;
    detectedContentType: 'image/png' | 'image/jpeg' | 'image/webp';
    fileSize: number;
    content: Buffer;
  }): Promise<{ attachment: FeedbackAttachmentMeta } | { error: 'not_found' | 'forbidden' | 'limit_exceeded' }> {
    return withTransaction(async (tx) => {
      const subRes = await tx.query<{ id: string; user_profile_id: string }>(
        `SELECT id, user_profile_id FROM feedback_submissions WHERE id = $1 FOR UPDATE`,
        [input.submissionId]
      );
      const sub = subRes.rows[0];
      if (!sub) return { error: 'not_found' };
      if (sub.user_profile_id !== input.uploaderProfileId && !input.isFeedbackAdmin) {
        return { error: 'forbidden' };
      }

      const countRes = await tx.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM feedback_attachments WHERE submission_id = $1`,
        [input.submissionId]
      );
      if (Number(countRes.rows[0]?.total || 0) >= MAX_ATTACHMENTS_PER_SUBMISSION) {
        return { error: 'limit_exceeded' };
      }

      const attRes = await tx.query<FeedbackAttachmentMeta>(
        `INSERT INTO feedback_attachments (
           submission_id, uploader_profile_id, storage_key, original_filename,
           detected_content_type, file_size, content
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, submission_id, uploader_profile_id, original_filename,
                   detected_content_type, file_size, created_at`,
        [
          input.submissionId,
          input.uploaderProfileId,
          input.storageKey,
          input.originalFilename,
          input.detectedContentType,
          input.fileSize,
          input.content,
        ]
      );

      await tx.query(
        `UPDATE feedback_submissions SET updated_at = NOW() WHERE id = $1`,
        [input.submissionId]
      );

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'feedback_submission', $2, 'attachment.uploaded', $3::jsonb)`,
        [
          input.uploaderProfileId,
          input.submissionId,
          JSON.stringify({ contentType: input.detectedContentType, fileSize: input.fileSize }),
        ]
      );

      return { attachment: attRes.rows[0] };
    });
  }

  async getAttachmentBinary(
    submissionId: string,
    attachmentId: string
  ): Promise<FeedbackAttachmentBinary | null> {
    const res = await this.db.query<FeedbackAttachmentBinary>(
      `SELECT a.id, a.submission_id, a.uploader_profile_id, a.storage_key,
              a.original_filename, a.detected_content_type, a.file_size,
              a.content, a.created_at, f.user_profile_id AS submission_owner_id
       FROM feedback_attachments a
       JOIN feedback_submissions f ON f.id = a.submission_id
       WHERE a.id = $1 AND a.submission_id = $2`,
      [attachmentId, submissionId]
    );
    return res.rows[0] || null;
  }

  // ============================================================================
  // Admin Methods (Platform Feedback Admins only — zero security_reports access)
  // ============================================================================

  async listAdminInbox(options: {
    search?: string;
    category?: FeedbackCategory;
    status?: FeedbackStatus;
    priority?: FeedbackPriority;
    assignedAdminId?: string;
    dateFrom?: string;
    dateTo?: string;
    sort?: 'newest' | 'oldest' | 'priority' | 'updated';
    limit?: number;
    offset?: number;
  } = {}): Promise<{ submissions: FeedbackSubmissionRow[]; total: number }> {
    const limit = Math.min(100, Math.max(1, options.limit ?? 25));
    const offset = Math.max(0, options.offset ?? 0);
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (options.search?.trim()) {
      const term = `%${options.search.trim().replace(/[\\%_]/g, '\\$&')}%`;
      params.push(term);
      conditions.push(
        `(f.title ILIKE $${params.length} ESCAPE '\\' OR f.description ILIKE $${params.length} ESCAPE '\\' OR f.reference_id ILIKE $${params.length} ESCAPE '\\')`
      );
    }
    if (options.category) {
      params.push(options.category);
      conditions.push(`f.category = $${params.length}`);
    }
    if (options.status) {
      params.push(options.status);
      conditions.push(`f.status = $${params.length}`);
    }
    if (options.priority) {
      params.push(options.priority);
      conditions.push(`f.priority = $${params.length}`);
    }
    if (options.assignedAdminId) {
      params.push(options.assignedAdminId);
      conditions.push(`f.assigned_admin_id = $${params.length}`);
    }
    if (options.dateFrom) {
      params.push(options.dateFrom);
      conditions.push(`f.created_at >= $${params.length}::timestamptz`);
    }
    if (options.dateTo) {
      params.push(options.dateTo);
      conditions.push(`f.created_at <= $${params.length}::timestamptz`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    let orderBy = 'f.created_at DESC';
    if (options.sort === 'oldest') orderBy = 'f.created_at ASC';
    else if (options.sort === 'updated') orderBy = 'f.updated_at DESC';
    else if (options.sort === 'priority') {
      orderBy = `CASE f.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC, f.created_at DESC`;
    }

    const countRes = await this.db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM feedback_submissions f ${whereClause}`,
      params
    );

    const listParams = [...params, limit, offset];
    const rowsRes = await this.db.query<FeedbackSubmissionRow>(
      `SELECT f.*,
              submitter.username AS submitter_username,
              submitter.email AS submitter_email,
              assignee.username AS assigned_admin_username,
              COALESCE(msg_agg.public_count, 0)::int AS public_message_count,
              COALESCE(msg_agg.total_count, 0)::int AS total_message_count,
              COALESCE(att_agg.att_count, 0)::int AS attachment_count
       FROM feedback_submissions f
       LEFT JOIN user_profiles submitter ON submitter.id = f.user_profile_id
       LEFT JOIN user_profiles assignee ON assignee.id = f.assigned_admin_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE visibility = 'public') AS public_count,
                COUNT(*) AS total_count
         FROM feedback_messages WHERE submission_id = f.id
       ) msg_agg ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS att_count FROM feedback_attachments WHERE submission_id = f.id
       ) att_agg ON true
       ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      submissions: rowsRes.rows,
      total: Number(countRes.rows[0]?.total || 0),
    };
  }

  async getAdminDetail(submissionId: string): Promise<{
    submission: FeedbackSubmissionRow;
    messages: FeedbackMessageRow[];
    attachments: FeedbackAttachmentMeta[];
    assignments: FeedbackAssignmentRow[];
    statusHistory: FeedbackStatusHistoryRow[];
    auditEvents: FeedbackAuditEventRow[];
  } | null> {
    const subRes = await this.db.query<FeedbackSubmissionRow>(
      `SELECT f.*,
              submitter.username AS submitter_username,
              submitter.email AS submitter_email,
              assignee.username AS assigned_admin_username
       FROM feedback_submissions f
       LEFT JOIN user_profiles submitter ON submitter.id = f.user_profile_id
       LEFT JOIN user_profiles assignee ON assignee.id = f.assigned_admin_id
       WHERE f.id = $1`,
      [submissionId]
    );
    const sub = subRes.rows[0];
    if (!sub) return null;

    const [msgRes, attRes, assignRes, histRes, auditRes] = await Promise.all([
      this.db.query<FeedbackMessageRow>(
        `SELECT m.*, up.username AS author_username
         FROM feedback_messages m
         LEFT JOIN user_profiles up ON up.id = m.author_profile_id
         WHERE m.submission_id = $1
         ORDER BY m.created_at ASC`,
        [submissionId]
      ),
      this.db.query<FeedbackAttachmentMeta>(
        `SELECT id, submission_id, uploader_profile_id, original_filename,
                detected_content_type, file_size, created_at
         FROM feedback_attachments
         WHERE submission_id = $1
         ORDER BY created_at ASC`,
        [submissionId]
      ),
      this.db.query<FeedbackAssignmentRow>(
        `SELECT a.*, up.username AS assigned_to_username
         FROM feedback_assignments a
         LEFT JOIN user_profiles up ON up.id = a.assigned_to_profile_id
         WHERE a.submission_id = $1
         ORDER BY a.assigned_at DESC`,
        [submissionId]
      ),
      this.db.query<FeedbackStatusHistoryRow>(
        `SELECT h.*, up.username AS changed_by_username
         FROM feedback_status_history h
         LEFT JOIN user_profiles up ON up.id = h.changed_by_profile_id
         WHERE h.submission_id = $1
         ORDER BY h.created_at ASC`,
        [submissionId]
      ),
      this.db.query<FeedbackAuditEventRow>(
        `SELECT e.*, up.username AS actor_username
         FROM feedback_audit_events e
         LEFT JOIN user_profiles up ON up.id = e.actor_profile_id
         WHERE e.resource_type = 'feedback_submission' AND e.resource_id = $1
         ORDER BY e.created_at DESC
         LIMIT 50`,
        [submissionId]
      ),
    ]);

    return {
      submission: sub,
      messages: msgRes.rows,
      attachments: attRes.rows,
      assignments: assignRes.rows,
      statusHistory: histRes.rows,
      auditEvents: auditRes.rows,
    };
  }

  async updateAdminTriage(
    submissionId: string,
    adminProfileId: string,
    patch: {
      status?: FeedbackStatus;
      priority?: FeedbackPriority;
      assignedAdminId?: string | null;
      duplicateOfId?: string | null;
      relatedSubmissionIds?: string[];
    }
  ): Promise<{
    submission: FeedbackSubmissionRow;
    previousStatus: FeedbackStatus;
    newStatus: FeedbackStatus;
  } | null> {
    return withTransaction(async (tx) => {
      const existingRes = await tx.query<FeedbackSubmissionRow>(
        `SELECT * FROM feedback_submissions WHERE id = $1 FOR UPDATE`,
        [submissionId]
      );
      const existing = existingRes.rows[0];
      if (!existing) return null;

      if (patch.duplicateOfId) {
        if (patch.duplicateOfId === submissionId) {
          throw new Error('Submission cannot be marked as duplicate of itself');
        }
        const dupRes = await tx.query<{ id: string }>(
          `SELECT id FROM feedback_submissions WHERE id = $1`,
          [patch.duplicateOfId]
        );
        if (!dupRes.rows[0]) {
          throw new Error('Duplicate target submission not found');
        }
      }

      const nextStatus = patch.status ?? existing.status;
      const nextPriority = patch.priority ?? existing.priority;
      const nextAssigned =
        patch.assignedAdminId !== undefined ? patch.assignedAdminId : existing.assigned_admin_id;
      const nextDuplicateOf =
        patch.duplicateOfId !== undefined ? patch.duplicateOfId : existing.duplicate_of_id;
      const nextRelated =
        patch.relatedSubmissionIds !== undefined
          ? patch.relatedSubmissionIds.filter((id) => id !== submissionId)
          : existing.related_submission_ids || [];

      const shouldSetResolvedAt =
        (nextStatus === 'resolved' || nextStatus === 'closed') &&
        existing.status !== 'resolved' &&
        existing.status !== 'closed';
      const shouldClearResolvedAt =
        nextStatus !== 'resolved' &&
        nextStatus !== 'closed' &&
        (existing.status === 'resolved' || existing.status === 'closed');

      const updatedRes = await tx.query<FeedbackSubmissionRow>(
        `UPDATE feedback_submissions
         SET status = $2,
             priority = $3,
             assigned_admin_id = $4,
             duplicate_of_id = $5,
             related_submission_ids = $6::jsonb,
             resolved_at = CASE
               WHEN $7::boolean THEN COALESCE(resolved_at, NOW())
               WHEN $8::boolean THEN NULL
               ELSE resolved_at
             END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          submissionId,
          nextStatus,
          nextPriority,
          nextAssigned,
          nextDuplicateOf,
          JSON.stringify(nextRelated),
          shouldSetResolvedAt,
          shouldClearResolvedAt,
        ]
      );

      if (nextStatus !== existing.status) {
        await tx.query(
          `INSERT INTO feedback_status_history (submission_id, previous_status, new_status, changed_by_profile_id)
           VALUES ($1, $2, $3, $4)`,
          [submissionId, existing.status, nextStatus, adminProfileId]
        );
      }

      if (patch.assignedAdminId !== undefined && patch.assignedAdminId !== existing.assigned_admin_id) {
        await tx.query(
          `INSERT INTO feedback_assignments (submission_id, assigned_to_profile_id, assigned_by_profile_id)
           VALUES ($1, $2, $3)`,
          [submissionId, patch.assignedAdminId, adminProfileId]
        );
      }

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'feedback_submission', $2, 'submission.triaged', $3::jsonb)`,
        [
          adminProfileId,
          submissionId,
          JSON.stringify({
            previousStatus: existing.status,
            newStatus: nextStatus,
            priority: nextPriority,
            assignedChanged: patch.assignedAdminId !== undefined,
          }),
        ]
      );

      return {
        submission: updatedRes.rows[0],
        previousStatus: existing.status,
        newStatus: nextStatus,
      };
    });
  }

  async addAdminMessage(
    submissionId: string,
    adminProfileId: string,
    input: { message: string; visibility: FeedbackMessageVisibility }
  ): Promise<{ message: FeedbackMessageRow; submission: FeedbackSubmissionRow } | null> {
    return withTransaction(async (tx) => {
      const subRes = await tx.query<FeedbackSubmissionRow>(
        `SELECT * FROM feedback_submissions WHERE id = $1`,
        [submissionId]
      );
      const sub = subRes.rows[0];
      if (!sub) return null;

      const msgRes = await tx.query<FeedbackMessageRow>(
        `INSERT INTO feedback_messages (submission_id, author_profile_id, message, visibility)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [submissionId, adminProfileId, input.message, input.visibility]
      );

      await tx.query(
        `UPDATE feedback_submissions SET updated_at = NOW() WHERE id = $1`,
        [submissionId]
      );

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'feedback_submission', $2, $3, '{}'::jsonb)`,
        [
          adminProfileId,
          submissionId,
          input.visibility === 'internal_note' ? 'message.admin_internal' : 'message.admin_public',
        ]
      );

      return { message: msgRes.rows[0], submission: sub };
    });
  }

  async getAnalytics(): Promise<FeedbackAnalytics> {
    // Queries ONLY feedback_submissions — security_reports is strictly excluded.
    const [summaryRes, byCategoryRes, byStatusRes, volumeRes] = await Promise.all([
      this.db.query<{
        total_submissions: string;
        new_submissions: string;
        under_review_submissions: string;
        open_bug_reports: string;
        feature_requests: string;
        resolved_submissions: string;
        avg_resolution_hours: string | null;
      }>(`
        SELECT
          COUNT(*)::text AS total_submissions,
          COUNT(*) FILTER (WHERE status = 'submitted')::text AS new_submissions,
          COUNT(*) FILTER (WHERE status = 'under_review')::text AS under_review_submissions,
          COUNT(*) FILTER (WHERE category = 'bug_report' AND status NOT IN ('resolved', 'closed', 'declined'))::text AS open_bug_reports,
          COUNT(*) FILTER (WHERE category = 'feature_request')::text AS feature_requests,
          COUNT(*) FILTER (WHERE status IN ('resolved', 'closed'))::text AS resolved_submissions,
          ROUND(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600.0) FILTER (WHERE resolved_at IS NOT NULL)::numeric, 2)::text AS avg_resolution_hours
        FROM feedback_submissions
      `),
      this.db.query<{ category: string; count: string }>(`
        SELECT category, COUNT(*)::text AS count
        FROM feedback_submissions
        GROUP BY category
        ORDER BY COUNT(*) DESC
      `),
      this.db.query<{ status: string; count: string }>(`
        SELECT status, COUNT(*)::text AS count
        FROM feedback_submissions
        GROUP BY status
        ORDER BY COUNT(*) DESC
      `),
      this.db.query<{ day: string; count: string }>(`
        SELECT TO_CHAR(DATE_TRUNC('day', created_at), 'YYYY-MM-DD') AS day,
               COUNT(*)::text AS count
        FROM feedback_submissions
        WHERE created_at >= NOW() - INTERVAL '14 days'
        GROUP BY DATE_TRUNC('day', created_at)
        ORDER BY DATE_TRUNC('day', created_at) ASC
      `),
    ]);

    const s = summaryRes.rows[0];
    return {
      totalSubmissions: Number(s?.total_submissions || 0),
      newSubmissions: Number(s?.new_submissions || 0),
      underReviewSubmissions: Number(s?.under_review_submissions || 0),
      openBugReports: Number(s?.open_bug_reports || 0),
      featureRequests: Number(s?.feature_requests || 0),
      resolvedSubmissions: Number(s?.resolved_submissions || 0),
      avgResolutionHours: s?.avg_resolution_hours !== null && s?.avg_resolution_hours !== undefined ? Number(s.avg_resolution_hours) : null,
      byCategory: byCategoryRes.rows.map((r) => ({ category: r.category, count: Number(r.count) })),
      byStatus: byStatusRes.rows.map((r) => ({ status: r.status, count: Number(r.count) })),
      volumeLast14Days: volumeRes.rows.map((r) => ({ day: r.day, count: Number(r.count) })),
    };
  }
}
