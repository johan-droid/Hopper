import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import { IngestionEngine } from '../src/engine/ingestion/ingestion.engine.js';
import {
  InMemoryCoordination,
  setCoordinationBackend,
  checkTenantRateLimit,
} from '../src/queue/coordination.js';

const SECRET = 'ingestion-test-secret';
const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();

const sign = (body: string, secret = SECRET) =>
  `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

const basePayload = () => ({
  installation: { id: 777 },
  repository: {
    id: 555,
    full_name: 'acme/widgets',
    owner: { login: 'acme', type: 'Organization' },
  },
  organization: { login: 'acme' },
  sender: { login: 'octocat' },
  workflow_job: {
    id: 9001,
    run_id: 4242,
    run_attempt: 2,
    workflow_name: 'CI',
    name: 'unit-tests',
    conclusion: 'failure',
    head_sha: 'e'.repeat(40),
    head_branch: 'main',
    html_url: 'https://github.com/acme/widgets/actions/runs/4242',
    steps: [
      { name: 'Setup', conclusion: 'success' },
      { name: 'Run tests', conclusion: 'failure' },
    ],
    pull_requests: [{ number: 7 }],
  },
});

describe('IngestionEngine (webhook ingress)', () => {
  let engine: IngestionEngine;

  beforeEach(() => {
    engine = new IngestionEngine(SECRET);
    setCoordinationBackend(new InMemoryCoordination());
  });

  afterEach(() => {
    setCoordinationBackend(null);
  });

  const ingest = (overrides: Record<string, unknown> = {}) => {
    const payload = (overrides.payload as object) ?? basePayload();
    const rawBody = JSON.stringify(payload);
    return engine.ingestGitHubWebhook({
      rawBody,
      signatureHeader: sign(rawBody),
      deliveryId: `delivery-${runSuffix}-${Math.random().toString(36).slice(2, 8)}`,
      githubEventHeader: 'workflow_job',
      payload,
      ...overrides,
    });
  };

  it('normalizes a valid signed workflow_job event into a canonical event', async () => {
    const result = await ingest();
    expect(result.valid).toBe(true);
    expect(result.statusCode).toBe(202);

    const event = result.canonicalEvent!;
    expect(event.eventId).toMatch(/^delivery-/);
    expect(event.source).toBe('github');
    expect(event.installationId).toBe(777);
    expect(event.orgLogin).toBe('acme');
    expect(event.accountType).toBe('Organization');
    expect(event.repoFullName).toBe('acme/widgets');
    expect(event.githubRunAttempt).toBe(2);
    expect(event.stepName).toBe('Run tests'); // the failed step wins
    expect(event.conclusion).toBe('failure');
    expect(event.branch).toBe('main');
    expect(event.prNumber).toBe(7);
    expect(event.actorLogin).toBe('octocat');
  });

  it('rejects a malformed payload missing the workflow_job object with 400', async () => {
    const payload = { repository: basePayload().repository, sender: { login: 'octocat' } };
    const rawBody = JSON.stringify(payload);
    const result = await engine.ingestGitHubWebhook({
      rawBody,
      signatureHeader: sign(rawBody),
      githubEventHeader: 'workflow_job',
      payload,
    });
    expect(result.valid).toBe(false);
    expect(result.statusCode).toBe(400);
    expect(result.error).toMatch(/missing workflow_job/);
  });

  it('ignores unhandled GitHub event types with 200', async () => {
    const result = await ingest({ githubEventHeader: 'push' });
    expect(result.valid).toBe(false);
    expect(result.statusCode).toBe(200);
    expect(result.error).toMatch(/Ignored unhandled GitHub event: push/);
  });

  it('fails with 500 when the webhook secret is not configured', async () => {
    const secretless = new IngestionEngine('');
    const rawBody = JSON.stringify(basePayload());
    const result = await secretless.ingestGitHubWebhook({
      rawBody,
      signatureHeader: sign(rawBody, 'anything'),
      githubEventHeader: 'workflow_job',
      payload: basePayload(),
    });
    expect(result.valid).toBe(false);
    expect(result.statusCode).toBe(500);
    expect(result.error).toMatch(/SECRET is not configured/);
  });

  it('rejects an invalid HMAC signature with 401', async () => {
    const rawBody = JSON.stringify(basePayload());
    const result = await engine.ingestGitHubWebhook({
      rawBody,
      signatureHeader: `sha256=${'f'.repeat(64)}`,
      deliveryId: `bad-sig-${runSuffix}`,
      githubEventHeader: 'workflow_job',
      payload: basePayload(),
    });
    expect(result.valid).toBe(false);
    expect(result.statusCode).toBe(401);
    expect(result.error).toMatch(/Invalid webhook signature/);
  });

  it('treats a redelivered webhook id as a duplicate instead of reprocessing', async () => {
    const deliveryId = `replay-${runSuffix}`;
    const first = await ingest({ deliveryId });
    expect(first.valid).toBe(true);
    expect(first.isDuplicate).toBeUndefined();

    const second = await ingest({ deliveryId });
    expect(second.valid).toBe(true);
    expect(second.statusCode).toBe(200);
    expect(second.isDuplicate).toBe(true);
    expect(second.error).toMatch(/Duplicate delivery ignored/);
  });

  it('returns 429 once the tenant rate-limit window is exhausted', async () => {
    const org = `rate-org-${runSuffix}`;
    const payload = {
      ...basePayload(),
      repository: { ...basePayload().repository, owner: { login: org, type: 'Organization' } },
      organization: { login: org },
    };

    // Consume the full default window (120/min) for this tenant.
    for (let i = 0; i < 120; i++) {
      const consumed = await checkTenantRateLimit(org);
      expect(consumed.allowed).toBe(true);
    }

    const rawBody = JSON.stringify(payload);
    const result = await engine.ingestGitHubWebhook({
      rawBody,
      signatureHeader: sign(rawBody),
      githubEventHeader: 'workflow_job',
      payload,
    });
    expect(result.valid).toBe(false);
    expect(result.statusCode).toBe(429);
    expect(result.error).toMatch(/rate limit exceeded/);
  });
});
