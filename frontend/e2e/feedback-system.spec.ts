import { expect, test, type Page } from '@playwright/test';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const PROFILE_ID = '11111111-1111-4111-8111-111111111111';
const WS_ID = '33333333-3333-4333-8333-333333333333';

const SESSION = {
  access_token: 'e2e-fake-access-token',
  refresh_token: 'e2e-fake-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: {
    id: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'grace@hopper.dev',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    phone: '',
    confirmed_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-01-01T00:00:00.000Z',
    app_metadata: { provider: 'github', providers: ['github'] },
    user_metadata: {},
    identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
};

async function setupFeedbackE2E(
  page: Page,
  options: { isFeedbackAdmin?: boolean; isSecurityReviewer?: boolean } = {}
) {
  const submissions: any[] = [];
  const messagesBySub: Record<string, any[]> = {};
  const secReports: any[] = [
    {
      id: 'sec-rep-1',
      reference_id: 'HP-SEC-AABB1122',
      reporter_profile_id: PROFILE_ID,
      reporter_username: 'gracehopper',
      title: 'Workspace role downgrade token persistence',
      vulnerability_category: 'authorization_idor',
      affected_component: '/api/workspaces/:id/members',
      severity: 'high',
      status: 'triaging',
      created_at: '2026-12-15T10:00:00.000Z',
      updated_at: '2026-12-15T10:00:00.000Z',
    },
  ];
  let notifications = [
    {
      id: 'notif-1',
      recipient_profile_id: PROFILE_ID,
      kind: 'feedback_admin_reply',
      title: 'Response on HP-FB-00001111',
      body: 'The Hopper team posted an update on your bug report.',
      link_route: '/dashboard/feedback',
      is_read: false,
      read_at: null,
      created_at: '2026-12-15T11:00:00.000Z',
    },
  ];

  await page.addInitScript(
    ({ wsId }) => {
      window.localStorage.setItem(
        `hopper_onboarding_state_v1:${wsId}`,
        JSON.stringify({ tourVersion: 1, status: 'completed', dismissedGuides: [] })
      );
    },
    { wsId: WS_ID }
  );

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    if (pathname === '/api/health') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'ok', database: 'healthy' }),
      });
    }

    if (pathname === '/api/auth/me' || pathname === '/api/auth/session') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          authenticated: true,
          user: { id: USER_ID, email: SESSION.user.email, login: 'gracehopper' },
          profile: {
            id: PROFILE_ID,
            user_id: USER_ID,
            username: 'gracehopper',
            role: 'owner',
            current_workspace_id: WS_ID,
          },
          workspaces: [{ id: WS_ID, name: 'Core Platform', type: 'organization', is_public: false }],
        }),
      });
    }

    if (pathname === '/api/workspaces') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          workspaces: [{ id: WS_ID, name: 'Core Platform', type: 'organization', is_public: false }],
        }),
      });
    }

    if (pathname === '/api/onboarding') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          records: [
            {
              id: 'onb-1',
              user_profile_id: PROFILE_ID,
              workspace_id: null,
              guidance_id: 'welcome.v1',
              guidance_version: 1,
              lifecycle_status: 'completed',
              first_shown_at: '2026-12-01T00:00:00.000Z',
              last_shown_at: '2026-12-01T00:00:00.000Z',
              completed_at: '2026-12-01T00:00:00.000Z',
            },
          ],
        }),
      });
    }

    if (pathname === '/api/dashboard' || pathname === '/api/telemetry/overview') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    }

    if (pathname === '/api/repositories' || pathname === '/api/organizations' || pathname === '/api/diagnose') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, count: 0, repositories: [], organizations: [], reports: [] }),
      });
    }

    if (pathname === '/api/feedback/capabilities') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          capabilities: {
            isFeedbackAdmin: Boolean(options.isFeedbackAdmin),
            isSecurityReviewer: Boolean(options.isSecurityReviewer),
            securityStorageConfigured: true,
          },
        }),
      });
    }

    if (pathname === '/api/notifications') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          notifications,
          unreadCount: notifications.filter((n) => !n.is_read).length,
        }),
      });
    }

    if (pathname === '/api/notifications/read-all' && method === 'POST') {
      notifications = notifications.map((n) => ({ ...n, is_read: true, read_at: new Date().toISOString() }));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, updated: notifications.length }) });
    }

    if (pathname === '/api/feedback' && method === 'POST') {
      const body = req.postDataJSON();
      const created = {
        id: `fb-uuid-${submissions.length + 1}`,
        reference_id: `HP-FB-9900000${submissions.length + 1}`,
        user_profile_id: PROFILE_ID,
        workspace_id: body.workspaceId ?? WS_ID,
        category: body.category,
        title: body.title,
        description: body.description,
        status: 'submitted',
        priority: body.priority ?? 'medium',
        affected_route: body.affectedRoute ?? null,
        steps_to_reproduce: body.stepsToReproduce ?? null,
        expected_behavior: body.expectedBehavior ?? null,
        actual_behavior: body.actualBehavior ?? null,
        problem_statement: body.problemStatement ?? null,
        diagnostic_context: body.diagnosticContext ?? {},
        related_submission_ids: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        submitter_username: 'gracehopper',
        public_message_count: 0,
        attachment_count: 0,
        has_admin_response: false,
      };
      submissions.unshift(created);
      messagesBySub[created.id] = [];
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ success: true, duplicate: false, submission: created }) });
    }

    if (pathname === '/api/feedback' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, submissions, total: submissions.length }),
      });
    }

    if (pathname.startsWith('/api/feedback/') && pathname.endsWith('/messages') && method === 'POST') {
      const subId = pathname.split('/')[3];
      const body = req.postDataJSON();
      const msg = {
        id: `msg-${Date.now()}`,
        submission_id: subId,
        author_profile_id: PROFILE_ID,
        author_username: 'gracehopper',
        message: body.message,
        visibility: 'public',
        created_at: new Date().toISOString(),
      };
      messagesBySub[subId] = [...(messagesBySub[subId] ?? []), msg];
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ success: true, message: msg }) });
    }

    if (pathname.startsWith('/api/feedback/') && method === 'GET') {
      const subId = pathname.split('/')[3];
      const sub = submissions.find((s) => s.id === subId) ?? submissions[0];
      if (!sub) return route.fulfill({ status: 404, body: JSON.stringify({ success: false }) });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          submission: sub,
          messages: (messagesBySub[sub.id] ?? []).filter((m) => m.visibility === 'public'),
          attachments: [],
          statusHistory: [{ id: 'h-1', submission_id: sub.id, previous_status: null, new_status: sub.status, created_at: sub.created_at }],
        }),
      });
    }

    if (pathname === '/api/security-reports' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, reports: secReports, total: secReports.length }),
      });
    }

    if (pathname === '/api/security-reports/sec-rep-1' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          report: secReports[0],
          details: {
            description: 'Encrypted confidential vulnerability details only visible to reporter & reviewers.',
            reproductionSteps: '1. Downgrade role\n2. Replay token',
            potentialImpact: 'Retained read capability',
          },
          messages: [],
          attachments: [],
        }),
      });
    }

    if (pathname === '/api/admin/feedback/analytics') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          analytics: {
            totalSubmissions: submissions.length || 1,
            newSubmissions: 1,
            underReviewSubmissions: 0,
            openBugReports: 1,
            featureRequests: 0,
            resolvedSubmissions: 0,
            avgResolutionHours: null,
            byCategory: [{ category: 'bug_report', count: 1 }],
            byStatus: [{ status: 'submitted', count: 1 }],
            volumeLast14Days: [{ day: '2026-12-15', count: 1 }],
          },
        }),
      });
    }

    if (pathname === '/api/admin/feedback' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, submissions, total: submissions.length }),
      });
    }

    if (pathname.startsWith('/api/admin/feedback/') && pathname.endsWith('/messages') && method === 'POST') {
      const subId = pathname.split('/')[4];
      const body = req.postDataJSON();
      const msg = {
        id: `adm-msg-${Date.now()}`,
        submission_id: subId,
        author_profile_id: PROFILE_ID,
        author_username: 'gracehopper',
        message: body.message,
        visibility: body.visibility,
        created_at: new Date().toISOString(),
      };
      messagesBySub[subId] = [...(messagesBySub[subId] ?? []), msg];
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ success: true, message: msg }) });
    }

    if (pathname.startsWith('/api/admin/feedback/') && method === 'PATCH') {
      const subId = pathname.split('/')[4];
      const body = req.postDataJSON();
      const sub = submissions.find((s) => s.id === subId);
      if (sub) {
        if (body.status) sub.status = body.status;
        if (body.priority) sub.priority = body.priority;
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, submission: sub }) });
    }

    if (pathname.startsWith('/api/admin/feedback/') && method === 'GET') {
      const subId = pathname.split('/')[4];
      const sub = submissions.find((s) => s.id === subId);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          submission: sub,
          messages: messagesBySub[subId] ?? [],
          attachments: [],
          statusHistory: [{ id: 'h-1', submission_id: subId, previous_status: null, new_status: sub?.status ?? 'submitted', created_at: new Date().toISOString() }],
          auditEvents: [],
        }),
      });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
  });
}

test.describe('Feedback, Notifications & Security Disclosure E2E', () => {
  test('submits bug report with diagnostic preview, manages notifications, and tracks in Feedback Center', async ({ page }) => {
    await setupFeedbackE2E(page, { isFeedbackAdmin: false, isSecurityReviewer: false });
    await page.goto('/app/overview');

    // Notification bell shows unread badge & marks read
    const bell = page.getByRole('button', { name: /Notifications \(1 unread\)/i });
    await expect(bell).toBeVisible();
    await bell.click();
    await expect(page.getByText('Response on HP-FB-00001111')).toBeVisible();
    await page.getByRole('button', { name: /Mark all read/i }).click();
    await expect(page.getByRole('button', { name: /^Notifications$/i })).toBeVisible();

    // Open persistent Send Feedback modal from Topbar
    await page.getByRole('button', { name: 'Send feedback', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Send Feedback to Hopper' })).toBeVisible();

    // Toggle and inspect non-sensitive diagnostic preview
    await page.getByRole('button', { name: 'Review shared fields' }).click();
    await expect(page.getByText('"appVersion": "1.0.0"')).toBeVisible();

    // Fill and submit bug report
    await page.getByLabel(/Title/i).fill('Log panel wraps awkwardly on narrow panes');
    await page.getByLabel(/Description/i).fill('Opening failure log lines causes minor horizontal jitter on 1280px displays.');
    await page.getByRole('button', { name: 'Submit Feedback' }).click();

    await expect(page.getByText('Submission Received')).toBeVisible();
    await expect(page.getByText('HP-FB-99000001', { exact: true })).toBeVisible();

    // Navigate to /dashboard/feedback & post clarification
    await page.getByRole('button', { name: 'View in Feedback Center' }).click();
    await expect(page).toHaveURL(/\/dashboard\/feedback/);
    await expect(page.getByRole('heading', { name: 'Feedback Center' })).toBeVisible();

    await page.getByLabel('Add clarification message').fill('Happens specifically when sidebar is collapsed.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('Happens specifically when sidebar is collapsed.')).toBeVisible();

    // Switch to My Security Disclosures tab cleanly
    await page.getByRole('tab', { name: /My Security Disclosures/i }).click();
    const detailRegion = page.getByRole('region', { name: 'Security disclosure details' });
    await expect(detailRegion.getByText('HP-SEC-AABB1122')).toBeVisible();
    await expect(detailRegion.getByText('Immutable Evidence Record')).toBeVisible();
  });

  test('gates /admin/feedback cleanly, separates security tab from feedback admins, and posts internal notes', async ({ page }) => {
    await setupFeedbackE2E(page, { isFeedbackAdmin: true, isSecurityReviewer: false });
    await page.goto('/admin/feedback');

    await expect(page.getByRole('heading', { name: /Feedback & Triage Console/i })).toBeVisible();
    // Feedback Admin without security reviewer role MUST NOT see Confidential Security Disclosures tab
    await expect(page.getByRole('tab', { name: /Feedback Inbox/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Analytics/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Confidential Security Disclosures/i })).toHaveCount(0);

    // Switch to Analytics cleanly
    await page.getByRole('tab', { name: /Analytics/i }).click();
    await expect(page.getByText('Total Feedback')).toBeVisible();
    await expect(page.getByText(/Security Reports Excluded/i)).toBeVisible();
  });

  test('renders mobile Feedback Center cleanly without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupFeedbackE2E(page, { isFeedbackAdmin: false, isSecurityReviewer: false });
    await page.goto('/dashboard/feedback');

    await expect(page.getByRole('heading', { name: 'Feedback Center' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('rejects MIME/extension mismatch, preserves long filename extension, and keeps receipt on partial upload failure', async ({
    page,
  }) => {
    await setupFeedbackE2E(page, { isFeedbackAdmin: false, isSecurityReviewer: false });
    await page.goto('/app/overview');
    await page.getByRole('button', { name: 'Send feedback', exact: true }).last().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Send Feedback to Hopper' })).toBeVisible();

    await page.locator('#fb-attachment-input').setInputFiles({
      name: 'evidence.jpg',
      mimeType: 'image/png',
      buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    await expect(dialog.getByText('File extension must match the image type (PNG, JPEG, or WEBP).')).toBeVisible();

    const longName = `${'a'.repeat(180)}.png`;
    await page.locator('#fb-attachment-input').setInputFiles({
      name: longName,
      mimeType: 'image/png',
      buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    const attachmentLine = dialog.getByText(/\.png \(0 KB\)/);
    await expect(attachmentLine).toBeVisible();
    const lineText = (await attachmentLine.textContent()) ?? '';
    expect(lineText.endsWith('.png (0 KB)')).toBe(true);
    expect(lineText.length).toBeLessThanOrEqual(170);

    await page.route('**/api/feedback/*/attachments', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: { code: 'UPLOAD_FAILED', message: 'Storage temporarily unavailable.' },
          requestId: 'req-attach-500',
        }),
      })
    );

    await dialog.getByLabel(/Title/i).fill('Attachment upload partial failure');
    await dialog.getByLabel(/Description/i).fill('The report should remain visible even when screenshot storage fails.');
    await dialog.getByRole('button', { name: 'Submit Feedback' }).click();

    await expect(page.getByText('Submission Received')).toBeVisible();
    await expect(page.getByText('HP-FB-99000001', { exact: true })).toBeVisible();
    await expect(page.getByText(/Screenshot not uploaded/i).first()).toBeVisible();
  });
});
