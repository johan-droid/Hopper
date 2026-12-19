import { describe, expect, it } from 'vitest';
import {
  collectSafeDiagnosticContext,
  preserveFilenameExtension,
  readImageAttachmentAsBase64,
  validateImageAttachmentFile,
} from './diagnostics';
import {
  FeedbackAnalyticsResponseSchema,
  FeedbackCapabilitiesSchema,
  FeedbackDetailResponseSchema,
  NotificationsListResponseSchema,
  SecurityReportDetailResponseSchema,
} from '../../api/schema';

describe('Feedback Diagnostics & Client Attachment Security', () => {
  it('collects only approved non-sensitive diagnostic fields and strips query tokens', () => {
    const ctx = collectSafeDiagnosticContext('11111111-1111-4111-8111-111111111111');
    expect(ctx.appVersion).toBe('1.0.0');
    expect(ctx.workspaceId).toBe('11111111-1111-4111-8111-111111111111');
    expect(Object.keys(ctx).sort()).toEqual([
      'appVersion',
      'browser',
      'os',
      'route',
      'timestamp',
      'workspaceId',
    ]);
    expect(JSON.stringify(ctx)).not.toMatch(/token|cookie|authorization|secret/i);
  });

  it('rejects disallowed MIME types, path traversal filenames, and oversized attachments client-side', async () => {
    const svgFile = new File(['<svg onload=alert(1)/>'], 'evil.svg', { type: 'image/svg+xml' });
    await expect(readImageAttachmentAsBase64(svgFile)).rejects.toThrow(/PNG, JPEG, and WEBP/i);

    const traversalFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], '../passwd.png', {
      type: 'image/png',
    });
    await expect(readImageAttachmentAsBase64(traversalFile)).rejects.toThrow(/invalid path/i);

    const oversized = new File([new Uint8Array(2 * 1024 * 1024 + 5)], 'big.png', {
      type: 'image/png',
    });
    await expect(readImageAttachmentAsBase64(oversized)).rejects.toThrow(/2 MB/i);
  });

  it('requires the file extension to match the image MIME type and preserves the extension', () => {
    const mismatch = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'screenshot.jpg', {
      type: 'image/png',
    });
    expect(validateImageAttachmentFile(mismatch)).toMatch(/extension must match/i);

    const missingExtension = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'screenshot', {
      type: 'image/png',
    });
    expect(validateImageAttachmentFile(missingExtension)).toMatch(/\.png, \.jpg/i);

    const valid = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'Screen Shot.PNG', {
      type: 'image/png',
    });
    expect(validateImageAttachmentFile(valid)).toBeNull();
    expect(preserveFilenameExtension('Screen Shot.PNG')).toBe('Screen Shot.PNG');
    expect(preserveFilenameExtension(`${'a'.repeat(200)}.webp`)).toMatch(/\.webp$/);
    expect(preserveFilenameExtension(`${'a'.repeat(200)}.webp`).length).toBe(160);
  });

  it('validates Zod response contracts for capabilities, analytics, and notifications', () => {
    expect(
      FeedbackCapabilitiesSchema.parse({
        success: true,
        capabilities: {
          isFeedbackAdmin: true,
          isSecurityReviewer: false,
          securityStorageConfigured: true,
        },
      }).capabilities.isFeedbackAdmin
    ).toBe(true);

    expect(
      FeedbackAnalyticsResponseSchema.parse({
        success: true,
        analytics: {
          totalSubmissions: 3,
          newSubmissions: 1,
          underReviewSubmissions: 1,
          openBugReports: 2,
          featureRequests: 1,
          resolvedSubmissions: 0,
          avgResolutionHours: null,
          byCategory: [{ category: 'bug_report', count: 2 }],
          byStatus: [{ status: 'submitted', count: 1 }],
          volumeLast14Days: [{ day: '2026-12-15', count: 3 }],
        },
      }).analytics.totalSubmissions
    ).toBe(3);

    expect(
      NotificationsListResponseSchema.parse({
        success: true,
        unreadCount: 0,
        notifications: [],
      }).unreadCount
    ).toBe(0);

    // Ensure schema parsers exported cleanly
    expect(FeedbackDetailResponseSchema).toBeDefined();
    expect(SecurityReportDetailResponseSchema).toBeDefined();
  });
});
