import { expect, test } from '@playwright/test';
import {
  FAILURE_ID,
  REPO_ID,
  SIGNATURE_ID,
  setupMockApp,
} from './support/app-mocks';

test.describe('Authenticated route behaviour', () => {
  test('activity, repository detail, and diagnosis history render real API data and filter correctly', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    await setupMockApp(page);

    await page.goto('/app/activity');
    await expect(page.getByRole('heading', { level: 1, name: 'Pipeline Activity' })).toBeVisible();
    await expect(page.getByText('CI Suite').first()).toBeVisible();
    await expect(page.getByText(/Default branch main/)).toBeVisible();

    await page.getByLabel('Search activity').fill('no-such-workflow');
    await expect(page.getByText('No activity matches these filters')).toBeVisible();
    await page.getByLabel('Search activity').fill('');
    await expect(page.getByText('CI Suite').first()).toBeVisible();

    const failureRow = page.getByRole('row', { name: `Inspect failure ${FAILURE_ID}` });
    await failureRow.click();
    await expect(page.getByRole('heading', { name: 'Failure detail' })).toBeVisible();
    await expect(page.getByText('FAIL auth.spec.ts').first()).toBeVisible();

    await page.goto(`/app/repositories/${REPO_ID}`);
    await expect(page.getByRole('heading', { level: 1, name: 'acme-eng/core-api' })).toBeVisible();
    await expect(page.getByText('1 matching of 1 recorded failures')).toBeVisible();
    const repoFailureRow = page.getByRole('row').filter({ hasText: 'CI Suite' }).first();
    await repoFailureRow.click();
    await expect(page.getByRole('heading', { name: 'Failure detail' })).toBeVisible();
    await expect(page.getByText('Exit code')).toBeVisible();
    await expect(page.getByText('This excerpt is the scrubbed copy stored by Hopper')).toBeVisible();

    await page.goto('/app/diagnoses');
    await expect(page.getByRole('heading', { level: 1, name: 'Diagnosis History' })).toBeVisible();
    await expect(page.getByText('Token expiry check failed under clock drift.')).toBeVisible();
    const diagnosisToggle = page.locator('main button[aria-expanded]').first();
    await expect(diagnosisToggle).toHaveAttribute('aria-expanded', 'false');
    await diagnosisToggle.click();
    await expect(diagnosisToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('Inspect JWT leeway configuration.')).toBeVisible();
    await expect(page.getByText('groq/llama-3.3-70b-versatile')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('investigations exercise ad-hoc diagnosis and stored signature detail', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    await setupMockApp(page);

    await page.goto('/app/investigations');
    await expect(page.getByRole('heading', { level: 1, name: 'Investigations' })).toBeVisible();
    await expect(
      page.getByText('Example content is loaded. Edit or replace it before relying on the result.')
    ).toBeVisible();

    await page.getByRole('button', { name: /run diagnosis/i }).click();
    await expect(page.getByTestId('split-inspector')).toBeVisible();
    const diagnosisTab = page.getByRole('tab', { name: 'Diagnosis' });
    if (await diagnosisTab.isVisible()) await diagnosisTab.click();
    await expect(page.getByRole('heading', { name: 'Diagnosis result' })).toBeVisible();
    await expect(page.getByText('AI hypothesis')).toBeVisible();
    await expect(page.getByText('groq', { exact: true })).toBeVisible();
    await expect(
      page.getByText('The JWT verifier expected an expired token but received active.')
    ).toBeVisible();
    await expect(page.getByText('Check clock drift handling in token verification.')).toBeVisible();
    await expect(page.getByText('npx vitest run src/auth/jwt-verifier.spec.ts')).toBeVisible();

    await page.goto(`/app/investigations/${SIGNATURE_ID}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Failure investigation' })).toBeVisible();
    await expect(page.getByText('auth.spec.ts › rejects expired token')).toBeVisible();
    await expect(page.getByText('1 same-SHA passes')).toBeVisible();
    await expect(page.getByText('sha256:abc123def4567890abcdef1234567890a…')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('reliability, integrations, and security pages expose real telemetry and sign-out clears state', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    await setupMockApp(page);

    await page.goto('/app/trends');
    await expect(page.getByRole('heading', { level: 1, name: 'Reliability' })).toBeVisible();
    await expect(page.getByText('Sampled events', { exact: true })).toBeVisible();
    await expect(page.getByText('acme-eng/core-api').first()).toBeVisible();
    await expect(page.getByText('Pass rate (sampled)')).toBeVisible();
    await expect(page.getByText('Distinct categories')).toBeVisible();

    await page.goto('/app/integrations');
    await expect(page.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
    await expect(page.getByText(/7d requests: 6/)).toBeVisible();
    await expect(page.getByText(/1 linked GitHub organization synced/)).toBeVisible();
    await expect(page.getByText(/Pending: 1, Processing: 0/)).toBeVisible();

    await page.goto('/app/settings/security');
    await expect(page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    await expect(page.getByText('workspace.created')).toBeVisible();
    await expect(page.getByText('HttpOnly cookie', { exact: true })).toBeVisible();
    await expect(page.getByText('Server-managed (7 days)')).toBeVisible();

    const logoutRequest = page.waitForRequest(
      (request) => request.url().endsWith('/api/auth/logout') && request.method() === 'POST'
    );
    await page.getByRole('button', { name: /sign out of session/i }).click();
    await logoutRequest;
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => localStorage.getItem('hopper_auth_token'))).toBeNull();

    expect(consoleErrors).toEqual([]);
  });

  test('invalid, missing, and failing failure routes recover with requestId', async ({ page }) => {
    await setupMockApp(page);
    await page.route('**/api/failures/bad-id', (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: { code: 'INVALID_ID', message: 'Invalid failure id' } }),
      })
    );
    await page.route('**/api/failures/server-fail', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'Diagnosis lookup failed.' },
          requestId: 'req-wave6-500',
        }),
      })
    );

    await page.goto('/app/failures/bad-id');
    await expect(page.getByRole('heading', { level: 1, name: /invalid failure id/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /return to pipeline activity/i })).toBeVisible();

    await page.goto('/app/failures/missing-id');
    await expect(page.getByRole('heading', { level: 1, name: /failure not found/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /return to pipeline activity/i })).toBeVisible();

    await page.goto('/app/failures/server-fail');
    await expect(page.getByRole('heading', { level: 1, name: /could not resolve this failure/i })).toBeVisible();
    await expect(page.getByText(/req-wave6-500/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /copy request id/i })).toBeVisible();

    await page.goto(`/app/failures/${FAILURE_ID}`);
    await expect(page.getByTestId('split-inspector')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Verified log evidence' })).toBeVisible();
    const diagnosisTab = page.getByRole('tab', { name: 'Diagnosis' });
    if (await diagnosisTab.isVisible()) await diagnosisTab.click();
    await expect(page.getByTestId('provenance-badge')).toHaveAttribute('data-provenance', 'ai');
    await expect(page.getByRole('button', { name: /copy fix prompt/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /copy markdown summary/i })).toBeVisible();
  });

  test('failure log viewer supports search, evidence navigation, keyboard focus and copy', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Split log evidence pane is desktop-only in this check.');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await setupMockApp(page);

    await page.goto(`/app/failures/${FAILURE_ID}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'CI Suite · integration-tests' })
    ).toBeVisible();
    const viewer = page.getByTestId('log-viewer');
    await expect(viewer).toBeVisible();

    const search = page.getByLabel('Search log lines');
    await search.fill('AssertionError');
    await expect(page.getByTestId('log-match-count')).toHaveText('1 match');
    await search.fill('no-such-token');
    await expect(page.getByTestId('log-match-count')).toHaveText('No matches');
    await search.fill('');

    const region = page.getByRole('region', { name: 'CI log output' });
    await region.focus();
    expect(await region.evaluate((el) => el === document.activeElement)).toBe(true);

    await viewer.getByRole('button', { name: 'Copy log' }).click();
    await expect(
      page.locator('[role="status"]').filter({ hasText: 'Copied to clipboard' }).first()
    ).toBeAttached();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toContain('AssertionError: expected 200 got 401');

    await page.getByRole('button', { name: /L2:/ }).click();
    await expect(viewer.locator('[data-line-number="2"]')).toHaveAttribute('data-flashing', 'true');
  });

  test('API failures produce an honest error state with retry', async ({ page }) => {
    await setupMockApp(page, { repositories: 'error' });

    await page.goto('/app/activity');
    await expect(page.getByRole('heading', { level: 1, name: 'Pipeline Activity' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Could not load repositories' })).toBeVisible();
    await expect(page.getByRole('button', { name: /retry/i })).toBeVisible();

    await page.goto('/app/trends');
    await expect(page.getByRole('heading', { level: 1, name: 'Reliability' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Could not load repositories' })).toBeVisible();

    await page.goto('/app/repositories');
    await expect(page.getByRole('heading', { name: /could not load repositories/i })).toBeVisible();
  });

  test('empty collections render explicit empty states, not fabricated activity', async ({ page }) => {
    await setupMockApp(page, { repositories: 'empty', diagnoses: 'empty' });

    await page.goto('/app/activity');
    await expect(page.getByText('No repositories in this workspace')).toBeVisible();
    await expect(page.getByText('No activity recorded')).toHaveCount(0);

    await page.goto('/app/repositories');
    await expect(page.getByText('No repositories connected')).toBeVisible();

    await page.goto('/app/diagnoses');
    await expect(page.getByText('No diagnoses stored')).toBeVisible();
    await expect(page.getByText('Token expiry check failed under clock drift.')).toHaveCount(0);
  });
});
