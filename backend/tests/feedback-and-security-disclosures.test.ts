import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import http from 'node:http';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import { getDatabasePool } from '../src/db/client.js';

function createSessionJwt(sub: string, email: string) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      jti: crypto.randomUUID(),
      sub,
      email,
      aud: 'authenticated',
      role: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', DEFAULT_DEV_JWT_SECRET)
    .update(`${h}.${p}`)
    .digest('base64url');
  return `${h}.${p}.${sig}`;
}

// Valid minimal 1x1 PNG binary (starts with 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]).toString('base64');

describe('Feedback, Bug Reporting, Notifications & Confidential Security Disclosures', () => {
  const suffix = Math.floor(Math.random() * 899999 + 100000).toString();
  const pool = getDatabasePool();
  const originalEncryptionKey = process.env.HOPPER_ENCRYPTION_KEY;
  const testEncryptionKey = crypto.randomBytes(32).toString('hex');

  const userASub = `fa000000-0000-4000-8000-${suffix}000001`;
  const userBSub = `fb000000-0000-4000-8000-${suffix}000002`;
  const fbAdminSub = `fc000000-0000-4000-8000-${suffix}000003`;
  const secRevSub = `fd000000-0000-4000-8000-${suffix}000004`;

  const tokenA = createSessionJwt(userASub, `fb_user_a_${suffix}@example.com`);
  const tokenB = createSessionJwt(userBSub, `fb_user_b_${suffix}@example.com`);
  const tokenFbAdmin = createSessionJwt(fbAdminSub, `fb_admin_${suffix}@example.com`);
  const tokenSecRev = createSessionJwt(secRevSub, `sec_rev_${suffix}@example.com`);

  let server: http.Server;
  let baseUrl: string;
  let workspaceAId: string;
  let workspaceBId: string;
  let profileAId: string;
  let profileBId: string;
  let profileFbAdminId: string;
  let profileSecRevId: string;

  const createdFeedbackIds: string[] = [];
  const createdSecurityReportIds: string[] = [];

  beforeAll(async () => {
    process.env.HOPPER_ENCRYPTION_KEY = testEncryptionKey;
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address() as any;
    baseUrl = `http://127.0.0.1:${address.port}`;

    // Provision profiles
    const profA = (await (
      await fetch(`${baseUrl}/api/user/profile`, { headers: { Authorization: `Bearer ${tokenA}` } })
    ).json()) as any;
    profileAId = profA.profile.id;

    const profB = (await (
      await fetch(`${baseUrl}/api/user/profile`, { headers: { Authorization: `Bearer ${tokenB}` } })
    ).json()) as any;
    profileBId = profB.profile.id;

    const profFb = (await (
      await fetch(`${baseUrl}/api/user/profile`, { headers: { Authorization: `Bearer ${tokenFbAdmin}` } })
    ).json()) as any;
    profileFbAdminId = profFb.profile.id;

    const profSec = (await (
      await fetch(`${baseUrl}/api/user/profile`, { headers: { Authorization: `Bearer ${tokenSecRev}` } })
    ).json()) as any;
    profileSecRevId = profSec.profile.id;

    // Assign separated platform capabilities directly via DB
    await pool.query(
      `UPDATE user_profiles SET is_feedback_admin = true, is_security_reviewer = false WHERE id = $1`,
      [profileFbAdminId]
    );
    await pool.query(
      `UPDATE user_profiles SET is_feedback_admin = false, is_security_reviewer = true WHERE id = $1`,
      [profileSecRevId]
    );

    // Create isolated workspaces so User A is an ordinary workspace owner/admin (NOT platform feedback admin)
    const wsARes = (await (
      await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: `FB WS A ${suffix}`, type: 'personal', isPublic: false }),
      })
    ).json()) as any;
    workspaceAId = wsARes.workspace.id;

    const wsBRes = (await (
      await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ name: `FB WS B ${suffix}`, type: 'personal', isPublic: false }),
      })
    ).json()) as any;
    workspaceBId = wsBRes.workspace.id;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (originalEncryptionKey !== undefined) {
      process.env.HOPPER_ENCRYPTION_KEY = originalEncryptionKey;
    } else {
      delete process.env.HOPPER_ENCRYPTION_KEY;
    }

    if (createdFeedbackIds.length > 0) {
      await pool.query(`DELETE FROM feedback_submissions WHERE id = ANY($1::uuid[])`, [createdFeedbackIds]).catch(() => {});
    }
    if (createdSecurityReportIds.length > 0) {
      await pool.query(`DELETE FROM security_reports WHERE id = ANY($1::uuid[])`, [createdSecurityReportIds]).catch(() => {});
    }
    await pool
      .query(`DELETE FROM hopper_notifications WHERE recipient_profile_id = ANY($1::uuid[])`, [
        [profileAId, profileBId, profileFbAdminId, profileSecRevId].filter(Boolean),
      ])
      .catch(() => {});
    await pool.query(`DELETE FROM workspaces WHERE id = ANY($1::uuid[])`, [[workspaceAId, workspaceBId].filter(Boolean)]).catch(() => {});
    await pool
      .query(`DELETE FROM user_profiles WHERE id = ANY($1::uuid[])`, [
        [profileAId, profileBId, profileFbAdminId, profileSecRevId].filter(Boolean),
      ])
      .catch(() => {});
  });

  it('rejects unauthenticated access across feedback, security reports, admin, and notifications', async () => {
    for (const path of [
      '/api/feedback',
      '/api/feedback/capabilities',
      '/api/security-reports',
      '/api/admin/feedback',
      '/api/admin/feedback/analytics',
      '/api/admin/security-reports',
      '/api/notifications',
    ]) {
      const res = await fetch(`${baseUrl}${path}`);
      expect(res.status, `${path} should require auth`).toBe(401);
    }
  });

  it('validates feedback capabilities and rejects security_report category on ordinary feedback endpoint', async () => {
    const capA = (await (
      await fetch(`${baseUrl}/api/feedback/capabilities`, { headers: { Authorization: `Bearer ${tokenA}` } })
    ).json()) as any;
    expect(capA.capabilities).toEqual({
      isFeedbackAdmin: false,
      isSecurityReviewer: false,
      securityStorageConfigured: true,
    });

    const capAdmin = (await (
      await fetch(`${baseUrl}/api/feedback/capabilities`, { headers: { Authorization: `Bearer ${tokenFbAdmin}` } })
    ).json()) as any;
    expect(capAdmin.capabilities.isFeedbackAdmin).toBe(true);
    expect(capAdmin.capabilities.isSecurityReviewer).toBe(false);

    const capSec = (await (
      await fetch(`${baseUrl}/api/feedback/capabilities`, { headers: { Authorization: `Bearer ${tokenSecRev}` } })
    ).json()) as any;
    expect(capSec.capabilities.isFeedbackAdmin).toBe(false);
    expect(capSec.capabilities.isSecurityReviewer).toBe(true);

    const rejectSecOnOrdinary = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        category: 'security_report',
        title: 'XSS vulnerability in login',
        description: 'Detailed bug description exceeding minimum chars',
      }),
    });
    expect(rejectSecOnOrdinary.status).toBe(400);
  });

  it('creates bug report with idempotency dedupe, enforces workspace isolation, and blocks fake/XSS attachments', async () => {
    // Reject submitting feedback attributed to another user's workspace
    const crossWs = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        category: 'bug_report',
        title: `Cross workspace attempt ${suffix}`,
        description: 'Should fail workspace authorization cleanly.',
        workspaceId: workspaceBId,
      }),
    });
    expect(crossWs.status).toBe(403);

    const idemKey = `bug-${suffix}-1`;
    const bugPayload = {
      category: 'bug_report',
      title: `Pipeline timeline clip ${suffix}`,
      description: 'Clicking failed step expands wrong log window on narrow viewports.',
      priority: 'high',
      workspaceId: workspaceAId,
      affectedRoute: '/app/activity',
      stepsToReproduce: '1. Open /app/activity\n2. Resize to 390px\n3. Click failure item',
      expectedBehavior: 'Step logs align cleanly inside detail drawer',
      actualBehavior: 'Header shifts horizontally',
      diagnosticContext: {
        appVersion: '1.0.0',
        browser: 'Chromium 131',
        os: 'Linux',
        route: '/app/activity',
        timestamp: new Date().toISOString(),
        workspaceId: workspaceAId,
      },
      idempotencyKey: idemKey,
    };

    const createRes = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify(bugPayload),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as any;
    expect(created.duplicate).toBe(false);
    expect(created.submission.reference_id).toMatch(/^HP-FB-[A-F0-9]{8}$/);
    const submissionId = created.submission.id;
    createdFeedbackIds.push(submissionId);

    // Duplicate replay with same user & Idempotency-Key returns existing record
    const replayRes = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify(bugPayload),
    });
    expect(replayRes.status).toBe(200);
    const replayed = (await replayRes.json()) as any;
    expect(replayed.duplicate).toBe(true);
    expect(replayed.submission.id).toBe(submissionId);

    // Fake .png containing SVG XSS script must fail magic-byte verification
    const fakeSvgBase64 = Buffer.from('<svg onload="alert(1)"><script>fetch("/steal")</script></svg>').toString('base64');
    const fakeRes = await fetch(`${baseUrl}/api/feedback/${submissionId}/attachments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ filename: 'evil.png', contentBase64: fakeSvgBase64 }),
    });
    expect(fakeRes.status).toBe(400);

    // Path traversal filename must fail
    const traversalRes = await fetch(`${baseUrl}/api/feedback/${submissionId}/attachments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ filename: '../../etc/passwd.png', contentBase64: VALID_PNG_BASE64 }),
    });
    expect(traversalRes.status).toBe(400);

    // Oversized base64 payload (>2MB) must fail with 413
    const hugeBase64 = Buffer.alloc(2 * 1024 * 1024 + 512, 0x41).toString('base64');
    const hugeRes = await fetch(`${baseUrl}/api/feedback/${submissionId}/attachments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ filename: 'huge.png', contentBase64: hugeBase64 }),
    });
    expect(hugeRes.status).toBe(413);

    // Valid PNG screenshot succeeds & downloads securely
    const validUpload = await fetch(`${baseUrl}/api/feedback/${submissionId}/attachments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ filename: 'timeline-clip.png', contentBase64: VALID_PNG_BASE64 }),
    });
    expect(validUpload.status).toBe(201);
    const uploadedMeta = ((await validUpload.json()) as any).attachment;
    expect(uploadedMeta.detected_content_type).toBe('image/png');

    // Cross-user cannot download or view User A's submission/attachment
    const userBView = await fetch(`${baseUrl}/api/feedback/${submissionId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(userBView.status).toBe(404);

    const userBDownload = await fetch(
      `${baseUrl}/api/feedback/${submissionId}/attachments/${uploadedMeta.id}`,
      { headers: { Authorization: `Bearer ${tokenB}` } }
    );
    expect(userBDownload.status).toBe(403);

    // Owner downloads with strict safe headers
    const ownerDownload = await fetch(
      `${baseUrl}/api/feedback/${submissionId}/attachments/${uploadedMeta.id}`,
      { headers: { Authorization: `Bearer ${tokenA}` } }
    );
    expect(ownerDownload.status).toBe(200);
    expect(ownerDownload.headers.get('content-type')).toBe('image/png');
    expect(ownerDownload.headers.get('content-disposition')).toContain('attachment;');
    expect(ownerDownload.headers.get('x-content-type-options')).toBe('nosniff');
    expect(ownerDownload.headers.get('cache-control')).toBe('private, no-store');
  });

  it('enforces admin triage RBAC, internal_note isolation, notifications, and analytics isolation', async () => {
    const submissionId = createdFeedbackIds[0];

    // Ordinary workspace admin (User A) CANNOT access feedback admin endpoints -> 403
    const wsAdminRes = await fetch(`${baseUrl}/api/admin/feedback`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(wsAdminRes.status).toBe(403);

    // Security reviewer WITHOUT feedback admin flag CANNOT access feedback admin inbox -> 403
    const secOnFbRes = await fetch(`${baseUrl}/api/admin/feedback`, {
      headers: { Authorization: `Bearer ${tokenSecRev}` },
    });
    expect(secOnFbRes.status).toBe(403);

    // Feedback admin posts BOTH a private internal_note and a public response
    const internalRes = await fetch(`${baseUrl}/api/admin/feedback/${submissionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFbAdmin}` },
      body: JSON.stringify({
        message: 'INTERNAL_SECRET_TRIAGE_NOTE: Reproduce on staging branch first.',
        visibility: 'internal_note',
      }),
    });
    expect(internalRes.status).toBe(201);

    const publicRes = await fetch(`${baseUrl}/api/admin/feedback/${submissionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFbAdmin}` },
      body: JSON.stringify({
        message: 'Thanks! We reproduced the timeline issue and queued a fix.',
        visibility: 'public',
      }),
    });
    expect(publicRes.status).toBe(201);

    // Status change triggers submitter notification
    const patchRes = await fetch(`${baseUrl}/api/admin/feedback/${submissionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFbAdmin}` },
      body: JSON.stringify({ status: 'in_progress', priority: 'critical', assignedAdminId: profileFbAdminId }),
    });
    expect(patchRes.status).toBe(200);

    // User A opens their feedback detail: sees public message + status history, NEVER internal_note or assigned_admin_id
    const userDetail = (await (
      await fetch(`${baseUrl}/api/feedback/${submissionId}`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as any;
    expect(userDetail.submission.status).toBe('in_progress');
    expect(userDetail.submission.assigned_admin_id).toBeUndefined();
    expect(userDetail.messages.some((m: any) => m.visibility === 'internal_note')).toBe(false);
    expect(JSON.stringify(userDetail)).not.toContain('INTERNAL_SECRET_TRIAGE_NOTE');
    expect(userDetail.messages.some((m: any) => m.message.includes('reproduced the timeline issue'))).toBe(true);
    expect(userDetail.statusHistory.length).toBeGreaterThanOrEqual(2);

    // Verify Notifications for User A: contains public update, ZERO internal notes, read/read-all isolation
    const notifsA = (await (
      await fetch(`${baseUrl}/api/notifications`, { headers: { Authorization: `Bearer ${tokenA}` } })
    ).json()) as any;
    expect(notifsA.unreadCount).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(notifsA.notifications)).not.toContain('INTERNAL_SECRET_TRIAGE_NOTE');

    const firstNotifId = notifsA.notifications[0].id;
    const crossRead = await fetch(`${baseUrl}/api/notifications/${firstNotifId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(crossRead.status).toBe(404);

    const markOne = await fetch(`${baseUrl}/api/notifications/${firstNotifId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(markOne.status).toBe(200);

    const markAll = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(markAll.status).toBe(200);

    // Admin analytics must execute cleanly
    const analyticsRes = await fetch(`${baseUrl}/api/admin/feedback/analytics`, {
      headers: { Authorization: `Bearer ${tokenFbAdmin}` },
    });
    expect(analyticsRes.status).toBe(200);
    const analyticsBody = (await analyticsRes.json()) as any;
    expect(analyticsBody.analytics.totalSubmissions).toBeGreaterThanOrEqual(1);
    expect(analyticsBody.analytics.openBugReports).toBeGreaterThanOrEqual(1);
  });

  it('encrypts confidential security reports at rest, fails closed when key missing, and isolates from Feedback Admins', async () => {
    const secretPoc = `SECRET_POC_PAYLOAD_${suffix}_JWT_BYPASS`;
    const secretDesc = `Detailed IDOR reproduction string that must be encrypted ${suffix}`;

    // 1. Fail-closed verification when HOPPER_ENCRYPTION_KEY is temporarily removed
    delete process.env.HOPPER_ENCRYPTION_KEY;
    const failClosedRes = await fetch(`${baseUrl}/api/security-reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        title: `Fail closed encryption check ${suffix}`,
        vulnerabilityCategory: 'authorization_idor',
        affectedComponent: '/api/workspaces/:id',
        severity: 'high',
        description: secretDesc,
        reproductionSteps: '1. Swap workspace UUID\n2. Observe response',
        potentialImpact: 'Cross-tenant disclosure',
        pocDescription: secretPoc,
      }),
    });
    expect(failClosedRes.status).toBe(503);

    // Restore key and submit confidential report
    process.env.HOPPER_ENCRYPTION_KEY = testEncryptionKey;
    const createSecRes = await fetch(`${baseUrl}/api/security-reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        title: `Confidential IDOR Report ${suffix}`,
        vulnerabilityCategory: 'authorization_idor',
        affectedComponent: '/api/workspaces/:id',
        severity: 'critical',
        description: secretDesc,
        reproductionSteps: '1. Capture bearer token\n2. Replay against workspace endpoint',
        potentialImpact: 'Unauthorized read of tenant metadata',
        pocDescription: secretPoc,
      }),
    });
    expect(createSecRes.status).toBe(201);
    const secBody = (await createSecRes.json()) as any;
    const reportId = secBody.report.id;
    createdSecurityReportIds.push(reportId);

    // Upload encrypted evidence PNG
    const encAttRes = await fetch(`${baseUrl}/api/security-reports/${reportId}/attachments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ filename: 'poc-evidence.png', contentBase64: VALID_PNG_BASE64 }),
    });
    expect(encAttRes.status).toBe(201);
    const encAttId = ((await encAttRes.json()) as any).attachment.id;

    // Raw Postgres verification: stored envelope MUST NOT contain plaintext description or PoC
    const rawDb = await pool.query(`SELECT encrypted_details FROM security_reports WHERE id = $1`, [reportId]);
    expect(rawDb.rows[0].encrypted_details).toMatch(/^v1:/);
    expect(rawDb.rows[0].encrypted_details).not.toContain(secretPoc);
    expect(rawDb.rows[0].encrypted_details).not.toContain(secretDesc);

    // Immutability: reporter cannot PATCH/delete original security report
    const reporterPatch = await fetch(`${baseUrl}/api/security-reports/${reportId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ status: 'resolved' }),
    });
    expect(reporterPatch.status).toBe(404);

    // STRICT ROLE ISOLATION: General Feedback Admin MUST receive 403 on security inbox, analytics must NOT include it
    const fbAdminSecRes = await fetch(`${baseUrl}/api/admin/security-reports`, {
      headers: { Authorization: `Bearer ${tokenFbAdmin}` },
    });
    expect(fbAdminSecRes.status).toBe(403);

    const fbAdminInbox = (await (
      await fetch(`${baseUrl}/api/admin/feedback`, { headers: { Authorization: `Bearer ${tokenFbAdmin}` } })
    ).json()) as any;
    expect(JSON.stringify(fbAdminInbox)).not.toContain(secBody.report.reference_id);

    // Generic notification sent to Security Reviewer MUST NOT leak secret PoC or title details
    const secNotifs = (await (
      await fetch(`${baseUrl}/api/notifications`, { headers: { Authorization: `Bearer ${tokenSecRev}` } })
    ).json()) as any;
    expect(secNotifs.notifications.some((n: any) => n.kind === 'security_report_submitted')).toBe(true);
    expect(JSON.stringify(secNotifs.notifications)).not.toContain(secretPoc);
    expect(JSON.stringify(secNotifs.notifications)).not.toContain(`Confidential IDOR Report ${suffix}`);

    // Authorized Security Reviewer decrypts details, posts internal + reporter messages, downloads evidence
    const revDetail = (await (
      await fetch(`${baseUrl}/api/admin/security-reports/${reportId}`, {
        headers: { Authorization: `Bearer ${tokenSecRev}` },
      })
    ).json()) as any;
    expect(revDetail.details.pocDescription).toBe(secretPoc);
    expect(revDetail.auditEvents.some((e: any) => e.action === 'security_report.viewed')).toBe(true);

    const revInternalRes = await fetch(`${baseUrl}/api/admin/security-reports/${reportId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenSecRev}` },
      body: JSON.stringify({
        message: 'INTERNAL_SEC_REVIEW_NOTE: Patch deployed to staging.',
        visibility: 'reviewer_internal',
      }),
    });
    expect(revInternalRes.status).toBe(201);

    const revPublicRes = await fetch(`${baseUrl}/api/admin/security-reports/${reportId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenSecRev}` },
      body: JSON.stringify({
        message: 'Thank you for the disclosure; we confirmed the finding and scheduled remediation.',
        visibility: 'reporter_and_reviewers',
      }),
    });
    expect(revPublicRes.status).toBe(201);

    // Original reporter views report: sees public reply & decrypted own details, NEVER reviewer_internal
    const reporterView = (await (
      await fetch(`${baseUrl}/api/security-reports/${reportId}`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as any;
    expect(reporterView.details.description).toBe(secretDesc);
    expect(JSON.stringify(reporterView)).not.toContain('INTERNAL_SEC_REVIEW_NOTE');
    expect(reporterView.messages.some((m: any) => m.message.includes('confirmed the finding'))).toBe(true);

    // Other user (User B) cannot read report or download evidence -> 404 / 403
    const userBReport = await fetch(`${baseUrl}/api/security-reports/${reportId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(userBReport.status).toBe(404);

    const userBEvidence = await fetch(
      `${baseUrl}/api/security-reports/${reportId}/attachments/${encAttId}`,
      { headers: { Authorization: `Bearer ${tokenB}` } }
    );
    expect(userBEvidence.status).toBe(403);

    // Security reviewer can download decrypted evidence
    const revEvidence = await fetch(
      `${baseUrl}/api/admin/security-reports/${reportId}/attachments/${encAttId}`,
      { headers: { Authorization: `Bearer ${tokenSecRev}` } }
    );
    expect(revEvidence.status).toBe(200);
    expect(revEvidence.headers.get('content-type')).toBe('image/png');
  });
});
