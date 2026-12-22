/**
 * Confidential Security Disclosure Repository (`security_reports`).
 *
 * Strictly isolated from ordinary feedback tables and analytics:
 *  - Encrypts sensitive vulnerability descriptions, PoCs, messages, and attachments
 *    at rest using AES-256-GCM (`HOPPER_ENCRYPTION_KEY`) and fails closed (503) when unconfigured.
 *  - Preserves immutable reporter-submitted vulnerability details and full audit trail.
 *  - Enforces strict reporter vs authorized security-reviewer boundaries.
 */

import crypto from 'node:crypto';
import { DatabaseExecutor, getDatabaseExecutor, withTransaction } from '../client.js';
import { decryptSecret, encryptSecret } from '../../lib/security/credential-crypto.js';

export type SecurityVulnerabilityCategory =
  | 'broken_access_control'
  | 'authentication'
  | 'authorization_idor'
  | 'sql_injection'
  | 'xss'
  | 'ssrf'
  | 'information_disclosure'
  | 'cryptographic_weakness'
  | 'business_logic'
  | 'other';

export type SecuritySeverity = 'low' | 'medium' | 'high' | 'critical';
export type SecurityReportStatus =
  | 'submitted'
  | 'triaging'
  | 'confirmed'
  | 'remediating'
  | 'resolved'
  | 'closed'
  | 'invalid';
export type SecurityMessageVisibility = 'reporter_and_reviewers' | 'reviewer_internal';

export interface SecurityReportDetails {
  description: string;
  reproductionSteps: string;
  potentialImpact: string;
  pocDescription?: string | null;
}

export interface SecurityReportSummary {
  id: string;
  reference_id: string;
  reporter_profile_id: string;
  reporter_username?: string | null;
  title: string;
  vulnerability_category: SecurityVulnerabilityCategory;
  affected_component: string;
  severity: SecuritySeverity;
  status: SecurityReportStatus;
  assigned_reviewer_id: string | null;
  assigned_reviewer_username?: string | null;
  remediation_notes: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  message_count?: number;
  attachment_count?: number;
}

export interface SecurityReportMessageDto {
  id: string;
  report_id: string;
  author_profile_id: string | null;
  author_username?: string | null;
  message: string;
  visibility: SecurityMessageVisibility;
  created_at: string;
}

export interface SecurityAttachmentMeta {
  id: string;
  report_id: string;
  uploader_profile_id: string | null;
  original_filename: string;
  detected_content_type: 'image/png' | 'image/jpeg' | 'image/webp';
  file_size: number;
  created_at: string;
}

export interface SecurityAuditEventDto {
  id: string;
  actor_profile_id: string | null;
  actor_username?: string | null;
  action: string;
  safe_metadata: Record<string, unknown>;
  created_at: string;
}

export class SecurityEncryptionConfigError extends Error {
  public readonly statusCode = 503;
  constructor(message = 'Security disclosure encrypted storage is not configured on this server') {
    super(message);
    this.name = 'SecurityEncryptionConfigError';
  }
}

const MAX_SECURITY_ATTACHMENTS = 5;

function generateSecurityReferenceId(): string {
  return `HP-SEC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function scopedIdempotencyKey(reporterProfileId: string, rawKey?: string | null): string | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  return `${reporterProfileId}:${trimmed.slice(0, 128)}`;
}

function encryptPayload(plaintext: string): string {
  try {
    return encryptSecret(plaintext);
  } catch (err) {
    if (err instanceof Error && err.message.includes('HOPPER_ENCRYPTION_KEY')) {
      throw new SecurityEncryptionConfigError();
    }
    throw err;
  }
}

function decryptPayload(envelope: string): string {
  try {
    return decryptSecret(envelope);
  } catch (err) {
    if (err instanceof Error && err.message.includes('HOPPER_ENCRYPTION_KEY')) {
      throw new SecurityEncryptionConfigError();
    }
    throw err;
  }
}

function parseDecryptedDetails(envelope: string): SecurityReportDetails {
  const raw = decryptPayload(envelope);
  const parsed = JSON.parse(raw) as SecurityReportDetails;
  return {
    description: parsed.description || '',
    reproductionSteps: parsed.reproductionSteps || '',
    potentialImpact: parsed.potentialImpact || '',
    pocDescription: parsed.pocDescription ?? null,
  };
}

interface SecurityReportRow extends SecurityReportSummary {
  encrypted_details: string;
}

interface SecurityReportMessageRow {
  id: string;
  report_id: string;
  author_profile_id: string | null;
  author_username?: string | null;
  encrypted_message: string;
  visibility: SecurityMessageVisibility;
  created_at: string;
}

interface SecurityAttachmentEncryptedRow extends SecurityAttachmentMeta {
  storage_key: string;
  encrypted_content: string;
  reporter_profile_id: string;
}

function toReporterSummary(row: SecurityReportSummary): Omit<
  SecurityReportSummary,
  'assigned_reviewer_id' | 'assigned_reviewer_username' | 'remediation_notes'
> {
  const {
    assigned_reviewer_id: _assignedReviewer,
    assigned_reviewer_username: _assignedReviewerUsername,
    remediation_notes: _remediationNotes,
    ...publicFields
  } = row;
  return publicFields;
}

export class SecurityReportRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async createReport(input: {
    reporterProfileId: string;
    idempotencyKey?: string | null;
    title: string;
    vulnerabilityCategory: SecurityVulnerabilityCategory;
    affectedComponent: string;
    severity: SecuritySeverity;
    details: SecurityReportDetails;
  }): Promise<{ report: ReturnType<typeof toReporterSummary>; duplicate: boolean }> {
    // Fail closed before opening DB transaction if HOPPER_ENCRYPTION_KEY is absent.
    const encryptedDetails = encryptPayload(JSON.stringify(input.details));
    const scopedKey = scopedIdempotencyKey(input.reporterProfileId, input.idempotencyKey);

    return withTransaction(async (tx) => {
      if (scopedKey) {
        const existing = await tx.query<SecurityReportSummary>(
          `SELECT id, reference_id, reporter_profile_id, title, vulnerability_category,
                  affected_component, severity, status, created_at, updated_at, resolved_at
           FROM security_reports WHERE idempotency_key = $1`,
          [scopedKey]
        );
        if (existing.rows[0]) {
          return { report: toReporterSummary(existing.rows[0]), duplicate: true };
        }
      }

      const refId = generateSecurityReferenceId();
      const inserted = await tx.query<SecurityReportSummary>(
        `INSERT INTO security_reports (
           reference_id, idempotency_key, reporter_profile_id, title,
           vulnerability_category, affected_component, severity, encrypted_details, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'submitted')
         RETURNING id, reference_id, reporter_profile_id, title, vulnerability_category,
                   affected_component, severity, status, created_at, updated_at, resolved_at`,
        [
          refId,
          scopedKey,
          input.reporterProfileId,
          input.title,
          input.vulnerabilityCategory,
          input.affectedComponent,
          input.severity,
          encryptedDetails,
        ]
      );

      const report = inserted.rows[0];

      // Safe audit metadata only — NEVER log vulnerability description or PoC.
      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'security_report', $2, 'security_report.created', $3::jsonb)`,
        [
          input.reporterProfileId,
          report.id,
          JSON.stringify({ severity: report.severity, vulnerabilityCategory: report.vulnerability_category }),
        ]
      );

      return { report: toReporterSummary(report), duplicate: false };
    });
  }

  async listForReporter(
    reporterProfileId: string,
    options: { limit?: number; offset?: number } = {}
  ): Promise<{ reports: Array<ReturnType<typeof toReporterSummary>>; total: number }> {
    const limit = Math.min(50, Math.max(1, options.limit ?? 20));
    const offset = Math.max(0, options.offset ?? 0);

    const [countRes, rowsRes] = await Promise.all([
      this.db.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM security_reports WHERE reporter_profile_id = $1`,
        [reporterProfileId]
      ),
      this.db.query<SecurityReportSummary>(
        `SELECT r.id, r.reference_id, r.reporter_profile_id, r.title, r.vulnerability_category,
                r.affected_component, r.severity, r.status, r.created_at, r.updated_at, r.resolved_at,
                COALESCE(msg_agg.msg_count, 0)::int AS message_count,
                COALESCE(att_agg.att_count, 0)::int AS attachment_count
         FROM security_reports r
         LEFT JOIN LATERAL (
           SELECT COUNT(*) FILTER (WHERE visibility = 'reporter_and_reviewers') AS msg_count
           FROM security_report_messages WHERE report_id = r.id
         ) msg_agg ON true
         LEFT JOIN LATERAL (
           SELECT COUNT(*) AS att_count FROM security_report_attachments WHERE report_id = r.id
         ) att_agg ON true
         WHERE r.reporter_profile_id = $1
         ORDER BY r.created_at DESC
         LIMIT $2 OFFSET $3`,
        [reporterProfileId, limit, offset]
      ),
    ]);

    return {
      reports: rowsRes.rows.map(toReporterSummary),
      total: Number(countRes.rows[0]?.total || 0),
    };
  }

  async getForReporterById(
    reporterProfileId: string,
    reportId: string
  ): Promise<{
    report: ReturnType<typeof toReporterSummary>;
    details: SecurityReportDetails;
    messages: SecurityReportMessageDto[];
    attachments: SecurityAttachmentMeta[];
  } | null> {
    const res = await this.db.query<SecurityReportRow>(
      `SELECT id, reference_id, reporter_profile_id, title, vulnerability_category,
              affected_component, severity, status, encrypted_details,
              created_at, updated_at, resolved_at
       FROM security_reports
       WHERE id = $1 AND reporter_profile_id = $2`,
      [reportId, reporterProfileId]
    );
    const row = res.rows[0];
    if (!row) return null;

    const details = parseDecryptedDetails(row.encrypted_details);

    const [msgRes, attRes] = await Promise.all([
      this.db.query<SecurityReportMessageRow>(
        `SELECT m.id, m.report_id, m.author_profile_id, up.username AS author_username,
                m.encrypted_message, m.visibility, m.created_at
         FROM security_report_messages m
         LEFT JOIN user_profiles up ON up.id = m.author_profile_id
         WHERE m.report_id = $1 AND m.visibility = 'reporter_and_reviewers'
         ORDER BY m.created_at ASC`,
        [reportId]
      ),
      this.db.query<SecurityAttachmentMeta>(
        `SELECT id, report_id, uploader_profile_id, original_filename,
                detected_content_type, file_size, created_at
         FROM security_report_attachments
         WHERE report_id = $1
         ORDER BY created_at ASC`,
        [reportId]
      ),
    ]);

    const messages: SecurityReportMessageDto[] = msgRes.rows.map((m) => ({
      id: m.id,
      report_id: m.report_id,
      author_profile_id: m.author_profile_id,
      author_username: m.author_username,
      message: decryptPayload(m.encrypted_message),
      visibility: m.visibility,
      created_at: m.created_at,
    }));

    const { encrypted_details: _enc, ...summary } = row;
    return {
      report: toReporterSummary(summary),
      details,
      messages,
      attachments: attRes.rows,
    };
  }

  async addReporterMessage(
    reporterProfileId: string,
    reportId: string,
    plaintextMessage: string
  ): Promise<{ message: SecurityReportMessageDto; report: ReturnType<typeof toReporterSummary> } | null> {
    const encryptedMessage = encryptPayload(plaintextMessage);

    return withTransaction(async (tx) => {
      const ownerRes = await tx.query<SecurityReportSummary>(
        `SELECT id, reference_id, reporter_profile_id, title, vulnerability_category,
                affected_component, severity, status, assigned_reviewer_id,
                created_at, updated_at, resolved_at
         FROM security_reports
         WHERE id = $1 AND reporter_profile_id = $2`,
        [reportId, reporterProfileId]
      );
      const report = ownerRes.rows[0];
      if (!report) return null;

      const msgRes = await tx.query<SecurityReportMessageRow>(
        `INSERT INTO security_report_messages (report_id, author_profile_id, encrypted_message, visibility)
         VALUES ($1, $2, $3, 'reporter_and_reviewers')
         RETURNING id, report_id, author_profile_id, encrypted_message, visibility, created_at`,
        [reportId, reporterProfileId, encryptedMessage]
      );

      await tx.query(`UPDATE security_reports SET updated_at = NOW() WHERE id = $1`, [reportId]);

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'security_report', $2, 'security_message.reporter_replied', '{}'::jsonb)`,
        [reporterProfileId, reportId]
      );

      const inserted = msgRes.rows[0];
      return {
        message: {
          id: inserted.id,
          report_id: inserted.report_id,
          author_profile_id: inserted.author_profile_id,
          message: plaintextMessage,
          visibility: inserted.visibility,
          created_at: inserted.created_at,
        },
        report: toReporterSummary(report),
      };
    });
  }

  async addAttachment(input: {
    reportId: string;
    uploaderProfileId: string;
    isSecurityReviewer: boolean;
    storageKey: string;
    originalFilename: string;
    detectedContentType: 'image/png' | 'image/jpeg' | 'image/webp';
    fileSize: number;
    buffer: Buffer;
  }): Promise<{ attachment: SecurityAttachmentMeta } | { error: 'not_found' | 'forbidden' | 'limit_exceeded' }> {
    const encryptedContent = encryptPayload(input.buffer.toString('base64'));

    return withTransaction(async (tx) => {
      const reportRes = await tx.query<{ id: string; reporter_profile_id: string }>(
        `SELECT id, reporter_profile_id FROM security_reports WHERE id = $1 FOR UPDATE`,
        [input.reportId]
      );
      const report = reportRes.rows[0];
      if (!report) return { error: 'not_found' };
      if (report.reporter_profile_id !== input.uploaderProfileId && !input.isSecurityReviewer) {
        return { error: 'forbidden' };
      }

      const countRes = await tx.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM security_report_attachments WHERE report_id = $1`,
        [input.reportId]
      );
      if (Number(countRes.rows[0]?.total || 0) >= MAX_SECURITY_ATTACHMENTS) {
        return { error: 'limit_exceeded' };
      }

      const attRes = await tx.query<SecurityAttachmentMeta>(
        `INSERT INTO security_report_attachments (
           report_id, uploader_profile_id, storage_key, original_filename,
           detected_content_type, file_size, encrypted_content
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, report_id, uploader_profile_id, original_filename,
                   detected_content_type, file_size, created_at`,
        [
          input.reportId,
          input.uploaderProfileId,
          input.storageKey,
          input.originalFilename,
          input.detectedContentType,
          input.fileSize,
          encryptedContent,
        ]
      );

      await tx.query(`UPDATE security_reports SET updated_at = NOW() WHERE id = $1`, [input.reportId]);

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'security_report', $2, 'security_attachment.uploaded', $3::jsonb)`,
        [
          input.uploaderProfileId,
          input.reportId,
          JSON.stringify({ contentType: input.detectedContentType, fileSize: input.fileSize }),
        ]
      );

      return { attachment: attRes.rows[0] };
    });
  }

  async getDecryptedAttachment(
    reportId: string,
    attachmentId: string
  ): Promise<{
    id: string;
    report_id: string;
    reporter_profile_id: string;
    original_filename: string;
    detected_content_type: 'image/png' | 'image/jpeg' | 'image/webp';
    file_size: number;
    buffer: Buffer;
  } | null> {
    const res = await this.db.query<SecurityAttachmentEncryptedRow>(
      `SELECT a.id, a.report_id, a.uploader_profile_id, a.storage_key,
              a.original_filename, a.detected_content_type, a.file_size,
              a.encrypted_content, a.created_at, r.reporter_profile_id
       FROM security_report_attachments a
       JOIN security_reports r ON r.id = a.report_id
       WHERE a.id = $1 AND a.report_id = $2`,
      [attachmentId, reportId]
    );
    const row = res.rows[0];
    if (!row) return null;

    const base64 = decryptPayload(row.encrypted_content);
    return {
      id: row.id,
      report_id: row.report_id,
      reporter_profile_id: row.reporter_profile_id,
      original_filename: row.original_filename,
      detected_content_type: row.detected_content_type,
      file_size: row.file_size,
      buffer: Buffer.from(base64, 'base64'),
    };
  }

  // ============================================================================
  // Security Reviewer Admin Inbox (Strictly requires `is_security_reviewer`)
  // ============================================================================

  async listReviewerInbox(options: {
    status?: SecurityReportStatus;
    severity?: SecuritySeverity;
    search?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<{ reports: SecurityReportSummary[]; total: number }> {
    const limit = Math.min(100, Math.max(1, options.limit ?? 25));
    const offset = Math.max(0, options.offset ?? 0);
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (options.status) {
      params.push(options.status);
      conditions.push(`r.status = $${params.length}`);
    }
    if (options.severity) {
      params.push(options.severity);
      conditions.push(`r.severity = $${params.length}`);
    }
    if (options.search?.trim()) {
      const term = `%${options.search.trim().replace(/[\\%_]/g, '\\$&')}%`;
      params.push(term);
      conditions.push(
        `(r.title ILIKE $${params.length} ESCAPE '\\' OR r.affected_component ILIKE $${params.length} ESCAPE '\\' OR r.reference_id ILIKE $${params.length} ESCAPE '\\')`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await this.db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM security_reports r ${whereClause}`,
      params
    );

    const listParams = [...params, limit, offset];
    const rowsRes = await this.db.query<SecurityReportSummary>(
      `SELECT r.id, r.reference_id, r.reporter_profile_id, reporter.username AS reporter_username,
              r.title, r.vulnerability_category, r.affected_component, r.severity,
              r.status, r.assigned_reviewer_id, reviewer.username AS assigned_reviewer_username,
              r.remediation_notes, r.created_at, r.updated_at, r.resolved_at,
              COALESCE(msg_agg.msg_count, 0)::int AS message_count,
              COALESCE(att_agg.att_count, 0)::int AS attachment_count
       FROM security_reports r
       LEFT JOIN user_profiles reporter ON reporter.id = r.reporter_profile_id
       LEFT JOIN user_profiles reviewer ON reviewer.id = r.assigned_reviewer_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS msg_count FROM security_report_messages WHERE report_id = r.id
       ) msg_agg ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS att_count FROM security_report_attachments WHERE report_id = r.id
       ) att_agg ON true
       ${whereClause}
       ORDER BY CASE r.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC,
                r.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      reports: rowsRes.rows,
      total: Number(countRes.rows[0]?.total || 0),
    };
  }

  async getReviewerDetail(
    reportId: string,
    reviewerProfileId: string
  ): Promise<{
    report: SecurityReportSummary;
    details: SecurityReportDetails;
    messages: SecurityReportMessageDto[];
    attachments: SecurityAttachmentMeta[];
    auditEvents: SecurityAuditEventDto[];
  } | null> {
    const res = await this.db.query<SecurityReportRow>(
      `SELECT r.id, r.reference_id, r.reporter_profile_id, reporter.username AS reporter_username,
              r.title, r.vulnerability_category, r.affected_component, r.severity,
              r.encrypted_details, r.status, r.assigned_reviewer_id,
              reviewer.username AS assigned_reviewer_username, r.remediation_notes,
              r.created_at, r.updated_at, r.resolved_at
       FROM security_reports r
       LEFT JOIN user_profiles reporter ON reporter.id = r.reporter_profile_id
       LEFT JOIN user_profiles reviewer ON reviewer.id = r.assigned_reviewer_id
       WHERE r.id = $1`,
      [reportId]
    );
    const row = res.rows[0];
    if (!row) return null;

    const details = parseDecryptedDetails(row.encrypted_details);

    // Record restricted access audit event whenever a security reviewer opens a confidential report.
    await this.db.query(
      `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
       VALUES ($1, 'security_report', $2, 'security_report.viewed', '{}'::jsonb)`,
      [reviewerProfileId, reportId]
    );

    const [msgRes, attRes, auditRes] = await Promise.all([
      this.db.query<SecurityReportMessageRow>(
        `SELECT m.id, m.report_id, m.author_profile_id, up.username AS author_username,
                m.encrypted_message, m.visibility, m.created_at
         FROM security_report_messages m
         LEFT JOIN user_profiles up ON up.id = m.author_profile_id
         WHERE m.report_id = $1
         ORDER BY m.created_at ASC`,
        [reportId]
      ),
      this.db.query<SecurityAttachmentMeta>(
        `SELECT id, report_id, uploader_profile_id, original_filename,
                detected_content_type, file_size, created_at
         FROM security_report_attachments
         WHERE report_id = $1
         ORDER BY created_at ASC`,
        [reportId]
      ),
      this.db.query<SecurityAuditEventDto>(
        `SELECT e.id, e.actor_profile_id, up.username AS actor_username,
                e.action, e.safe_metadata, e.created_at
         FROM feedback_audit_events e
         LEFT JOIN user_profiles up ON up.id = e.actor_profile_id
         WHERE e.resource_type = 'security_report' AND e.resource_id = $1
         ORDER BY e.created_at DESC
         LIMIT 50`,
        [reportId]
      ),
    ]);

    const messages: SecurityReportMessageDto[] = msgRes.rows.map((m) => ({
      id: m.id,
      report_id: m.report_id,
      author_profile_id: m.author_profile_id,
      author_username: m.author_username,
      message: decryptPayload(m.encrypted_message),
      visibility: m.visibility,
      created_at: m.created_at,
    }));

    const { encrypted_details: _enc, ...summary } = row;
    return {
      report: summary,
      details,
      messages,
      attachments: attRes.rows,
      auditEvents: auditRes.rows,
    };
  }

  async updateReviewerTriage(
    reportId: string,
    reviewerProfileId: string,
    patch: {
      status?: SecurityReportStatus;
      severity?: SecuritySeverity;
      assignedReviewerId?: string | null;
      remediationNotes?: string | null;
    }
  ): Promise<{ report: SecurityReportSummary; previousStatus: SecurityReportStatus; newStatus: SecurityReportStatus } | null> {
    return withTransaction(async (tx) => {
      const existingRes = await tx.query<SecurityReportSummary>(
        `SELECT id, reference_id, reporter_profile_id, title, vulnerability_category,
                affected_component, severity, status, assigned_reviewer_id,
                remediation_notes, created_at, updated_at, resolved_at
         FROM security_reports WHERE id = $1 FOR UPDATE`,
        [reportId]
      );
      const existing = existingRes.rows[0];
      if (!existing) return null;

      const nextStatus = patch.status ?? existing.status;
      const nextSeverity = patch.severity ?? existing.severity;
      const nextAssigned =
        patch.assignedReviewerId !== undefined ? patch.assignedReviewerId : existing.assigned_reviewer_id;
      const nextRemediation =
        patch.remediationNotes !== undefined ? patch.remediationNotes : existing.remediation_notes;

      const shouldSetResolvedAt =
        (nextStatus === 'resolved' || nextStatus === 'closed') &&
        existing.status !== 'resolved' &&
        existing.status !== 'closed';
      const shouldClearResolvedAt =
        nextStatus !== 'resolved' &&
        nextStatus !== 'closed' &&
        (existing.status === 'resolved' || existing.status === 'closed');

      const updatedRes = await tx.query<SecurityReportSummary>(
        `UPDATE security_reports
         SET status = $2,
             severity = $3,
             assigned_reviewer_id = $4,
             remediation_notes = $5,
             resolved_at = CASE
               WHEN $6::boolean THEN COALESCE(resolved_at, NOW())
               WHEN $7::boolean THEN NULL
               ELSE resolved_at
             END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, reference_id, reporter_profile_id, title, vulnerability_category,
                   affected_component, severity, status, assigned_reviewer_id,
                   remediation_notes, created_at, updated_at, resolved_at`,
        [
          reportId,
          nextStatus,
          nextSeverity,
          nextAssigned,
          nextRemediation,
          shouldSetResolvedAt,
          shouldClearResolvedAt,
        ]
      );

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'security_report', $2, 'security_report.triaged', $3::jsonb)`,
        [
          reviewerProfileId,
          reportId,
          JSON.stringify({
            previousStatus: existing.status,
            newStatus: nextStatus,
            severity: nextSeverity,
          }),
        ]
      );

      return {
        report: updatedRes.rows[0],
        previousStatus: existing.status,
        newStatus: nextStatus,
      };
    });
  }

  async addReviewerMessage(
    reportId: string,
    reviewerProfileId: string,
    input: { message: string; visibility: SecurityMessageVisibility }
  ): Promise<{ message: SecurityReportMessageDto; report: SecurityReportSummary } | null> {
    const encryptedMessage = encryptPayload(input.message);

    return withTransaction(async (tx) => {
      const reportRes = await tx.query<SecurityReportSummary>(
        `SELECT id, reference_id, reporter_profile_id, title, vulnerability_category,
                affected_component, severity, status, assigned_reviewer_id,
                remediation_notes, created_at, updated_at, resolved_at
         FROM security_reports WHERE id = $1`,
        [reportId]
      );
      const report = reportRes.rows[0];
      if (!report) return null;

      const msgRes = await tx.query<SecurityReportMessageRow>(
        `INSERT INTO security_report_messages (report_id, author_profile_id, encrypted_message, visibility)
         VALUES ($1, $2, $3, $4)
         RETURNING id, report_id, author_profile_id, encrypted_message, visibility, created_at`,
        [reportId, reviewerProfileId, encryptedMessage, input.visibility]
      );

      await tx.query(`UPDATE security_reports SET updated_at = NOW() WHERE id = $1`, [reportId]);

      await tx.query(
        `INSERT INTO feedback_audit_events (actor_profile_id, resource_type, resource_id, action, safe_metadata)
         VALUES ($1, 'security_report', $2, 'security_message.reviewer_posted', $3::jsonb)`,
        [reviewerProfileId, reportId, JSON.stringify({ visibility: input.visibility })]
      );

      const inserted = msgRes.rows[0];
      return {
        message: {
          id: inserted.id,
          report_id: inserted.report_id,
          author_profile_id: inserted.author_profile_id,
          message: input.message,
          visibility: inserted.visibility,
          created_at: inserted.created_at,
        },
        report,
      };
    });
  }
}
