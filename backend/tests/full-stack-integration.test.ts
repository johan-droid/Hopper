import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import { getDatabasePool } from '../src/db/client.js';
import { OrganizationRepository } from '../src/db/repositories/organization.repository.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../src/db/repositories/failure-signature.repository.js';
import { WorkflowFailureRepository } from '../src/db/repositories/workflow-failure.repository.js';
import { DiagnosticReportRepository } from '../src/db/repositories/diagnostic-report.repository.js';
import {
  encryptSecret,
  decryptSecret,
  maskSecretValue,
} from '../src/lib/security/credential-crypto.js';
import { sanitizeTelemetryPayload } from '../src/lib/telemetry/event-recorder.js';

const exampleAwsKey = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');

function createToken(userId: string, email: string) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      sub: userId,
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

describe('Full-Stack Integration: Failures, Organizations, Hash Lookup, Telemetry & Crypto', () => {
  const suffix = Math.floor(Math.random() * 899999 + 100000).toString();
  const ownerSub = `f1000000-0000-4000-8000-${suffix}000001`;
  const devSub = `f2000000-0000-4000-8000-${suffix}000002`;
  const outsiderSub = `f3000000-0000-4000-8000-${suffix}000003`;

  const ownerToken = createToken(ownerSub, `owner_${suffix}@fs.test`);
  const devToken = createToken(devSub, `dev_${suffix}@fs.test`);
  const outsiderToken = createToken(outsiderSub, `outsider_${suffix}@fs.test`);

  let server: any;
  let port: number;
  const pool = getDatabasePool();

  let workspaceId: string;
  let orgId: string;
  let repoId: string;
  let sigId: string;
  let sigHash: string;
  let failureId: string;

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;

    await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const devProfRes = await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
      headers: { Authorization: `Bearer ${devToken}` },
    });
    const devProfileId = ((await devProfRes.json()) as any).profile.id;
    await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
      headers: { Authorization: `Bearer ${outsiderToken}` },
    });

    const wsRes = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        name: `FS Audit WS ${suffix}`,
        type: 'organization',
        isPublic: false,
      }),
    });
    workspaceId = ((await wsRes.json()) as any).workspace.id;

    // Add developer member to verify RBAC distinction on audit logs
    await fetch(`http://127.0.0.1:${port}/api/workspaces/${workspaceId}/members`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ userId: devProfileId, role: 'developer' }),
    });

    const orgRepo = new OrganizationRepository();
    const repoRepo = new RepositoryRepository();
    const sigRepo = new FailureSignatureRepository();
    const failureRepo = new WorkflowFailureRepository();
    const reportRepo = new DiagnosticReportRepository();

    const org = await orgRepo.upsert({
      githubInstallationId: Number(`55${suffix}`),
      githubAccountLogin: `fs-audit-org-${suffix}`,
      githubAccountType: 'Organization',
      plan: 'free',
      workspaceId,
    });
    orgId = org.id;
    await orgRepo.updateSlackWebhook(org.id, 'https://hooks.slack.com/services/T00/B00/SECRET_TOKEN');

    const repo = await repoRepo.upsert({
      orgId: org.id,
      githubRepoId: Number(`66${suffix}`),
      fullName: `fs-audit-org-${suffix}/web-app`,
      defaultBranch: 'main',
      workspaceId,
    });
    repoId = repo.id;

    sigHash = `sha256:fs_hash_${suffix}_abcdef123456`;
    const sig = await sigRepo.upsert({
      repoId: repo.id,
      signatureHash: sigHash,
      normalizedTemplate: 'TypeError: Cannot read properties of undefined',
      testIdentifier: 'src/cart.spec.ts > Cart > checkout',
      errorCategory: 'test_assertion',
      flakinessScore: 42.5,
      cachedRootCause: 'Null cart item state in checkout reducer.',
      cachedNextCheck: 'Guard item.price before reducing total.',
    });
    sigId = sig.id;

    const failure = await failureRepo.create({
      repoId: repo.id,
      signatureId: sig.id,
      githubRunId: Number(`77${suffix}`),
      githubJobId: Number(`88${suffix}`),
      workflowName: 'CI Pipeline',
      jobName: 'unit-tests',
      failedStepName: 'Run Vitest',
      commitSha: 'deadbeef1234567890abcdef1234567890abcdef',
      branch: 'main',
      prNumber: 12,
      actorLogin: 'octocat',
      durationMs: 18500,
      exitCode: 1,
      sanitizedLogSnippet: `TypeError at cart.spec.ts:19 AWS_KEY=${exampleAwsKey}`,
    });
    failureId = failure.id;

    await reportRepo.create({
      failureId: failure.id,
      rootCauseClues: 'Missing null guard in reducer.',
      likelyFlakyTest: 'src/cart.spec.ts > Cart > checkout',
      flakyConfidence: 42.5,
      relevantLogLines: [
        { line_number: 19, content: 'TypeError at cart.spec.ts:19', explanation: 'Throw site' },
      ],
      suggestedNextCheck: 'Add default empty array guard.',
      llmModelUsed: 'deterministic-pattern-matcher',
      promptTokens: 0,
      completionTokens: 0,
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.query('DELETE FROM diagnostic_reports WHERE failure_id = $1', [failureId]);
    await pool.query('DELETE FROM workflow_failures WHERE id = $1', [failureId]);
    await pool.query('DELETE FROM failure_signatures WHERE id = $1', [sigId]);
    await pool.query('DELETE FROM repositories WHERE id = $1', [repoId]);
    await pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
    await pool.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
  });

  describe('1. Single Failure Endpoint (GET /api/failures/:failureId)', () => {
    it('rejects unauthenticated callers with 401', async () => {
      const res = await fetch(`http://127.0.0.1:${port}/api/failures/${failureId}`);
      expect(res.status).toBe(401);
    });

    it('returns 400 on malformed failureId and 404 on unknown UUID without database errors', async () => {
      const badRes = await fetch(`http://127.0.0.1:${port}/api/failures/not-a-uuid`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(badRes.status).toBe(400);

      const missingRes = await fetch(
        `http://127.0.0.1:${port}/api/failures/00000000-0000-0000-0000-000000000000`,
        { headers: { Authorization: `Bearer ${ownerToken}` } }
      );
      expect(missingRes.status).toBe(404);
    });

    it('blocks cross-tenant access with 403 (IDOR protection)', async () => {
      const res = await fetch(`http://127.0.0.1:${port}/api/failures/${failureId}`, {
        headers: { Authorization: `Bearer ${outsiderToken}` },
      });
      expect(res.status).toBe(403);
    });

    it('returns failure detail, scrubbed log snippet, signature link, and diagnosis for workspace member', async () => {
      const res = await fetch(`http://127.0.0.1:${port}/api/failures/${failureId}`, {
        headers: { Authorization: `Bearer ${devToken}` },
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
      expect(data.failure.id).toBe(failureId);
      expect(data.failure.signatureId).toBe(sigId);
      expect(data.failure.signatureHash).toBe(sigHash);
      expect(data.failure.sanitizedLogSnippet).not.toContain(exampleAwsKey);
      expect(data.failure.sanitizedLogSnippet).toContain('[REDACTED_AWS_KEY]');
      expect(data.report.rootCauseClues).toContain('Missing null guard');
    });
  });

  describe('2. Signature Hash Resolution (GET /api/signatures/:hash)', () => {
    it('resolves a failure signature by its SHA-256 signatureHash for authorized member', async () => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/signatures/${encodeURIComponent(sigHash)}`,
        { headers: { Authorization: `Bearer ${ownerToken}` } }
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.id).toBe(sigId);
      expect(data.signatureHash).toBe(sigHash);
      expect(data.crossRunTimeline[0].id).toBe(failureId);
    });

    it('blocks outsider resolving foreign workspace signature by hash with 403', async () => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/signatures/${encodeURIComponent(sigHash)}`,
        { headers: { Authorization: `Bearer ${outsiderToken}` } }
      );
      expect(res.status).toBe(403);
    });

    it('returns 404 for unknown signature hash', async () => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/signatures/sha256:nonexistent_hash_000`,
        { headers: { Authorization: `Bearer ${ownerToken}` } }
      );
      expect(res.status).toBe(404);
    });
  });

  describe('3. Organizations Quota Endpoint (GET /api/organizations)', () => {
    it('blocks outsider from querying workspace organizations', async () => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/organizations?workspaceId=${workspaceId}`,
        { headers: { Authorization: `Bearer ${outsiderToken}` } }
      );
      expect(res.status).toBe(403);
    });

    it('returns sanitized quota and plan fields without leaking Stripe IDs or webhook URLs', async () => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/organizations?workspaceId=${workspaceId}`,
        { headers: { Authorization: `Bearer ${devToken}` } }
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.organizations.length).toBe(1);
      const org = data.organizations[0];
      expect(org.slug).toBe(`fs-audit-org-${suffix}`);
      expect(org.plan).toBe('free');
      expect(org.monthly_run_limit).toBeUndefined();
      expect(org.has_slack_webhook).toBe(true);
      expect(org.slack_webhook_url).toBeUndefined();
      expect(org.stripe_customer_id).toBeUndefined();
      expect(org.stripe_subscription_id).toBeUndefined();
    });
  });

  describe('4. Telemetry & RBAC Audit Logs (/api/telemetry/*)', () => {
    it('serves real workspace pipeline & queue telemetry to workspace members', async () => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/telemetry/overview?workspaceId=${workspaceId}`,
        { headers: { Authorization: `Bearer ${devToken}` } }
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.pipeline.repositories).toBeGreaterThanOrEqual(1);
      expect(data.pipeline.failures7d).toBeGreaterThanOrEqual(1);
      expect(data.pipeline.diagnoses7d).toBeGreaterThanOrEqual(1);
      expect(typeof data.queue.pending).toBe('number');
    });

    it('restricts audit logs to workspace owner/admin and exposes recorded actions', async () => {
      const devRes = await fetch(
        `http://127.0.0.1:${port}/api/telemetry/audit-logs?workspaceId=${workspaceId}`,
        { headers: { Authorization: `Bearer ${devToken}` } }
      );
      expect(devRes.status).toBe(403);

      const ownerRes = await fetch(
        `http://127.0.0.1:${port}/api/telemetry/audit-logs?workspaceId=${workspaceId}`,
        { headers: { Authorization: `Bearer ${ownerToken}` } }
      );
      expect(ownerRes.status).toBe(200);
      const ownerData = (await ownerRes.json()) as any;
      expect(Array.isArray(ownerData.logs)).toBe(true);
      expect(ownerData.logs.some((l: any) => l.action === 'workspace.created')).toBe(true);
      expect(ownerData.logs.some((l: any) => l.action === 'workspace.member_added')).toBe(true);
    });
  });

  describe('5. Credential Envelope Encryption & Telemetry Scrubbing', () => {
    it('encrypts/decrypts secrets with AES-256-GCM, supports key rotation, and detects tampering', () => {
      const prevEnv = process.env.HOPPER_ENCRYPTION_KEY;
      const prevId = process.env.HOPPER_ENCRYPTION_KEY_ID;
      const prevRing = process.env.HOPPER_ENCRYPTION_PREVIOUS_KEYS;

      try {
        process.env.HOPPER_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        process.env.HOPPER_ENCRYPTION_KEY_ID = 'k1';

        const secret = ['ghp_', 'TestSecretCredentialToken', '1234567890'].join('');
        const envelope = encryptSecret(secret);
        expect(envelope.startsWith('v1:k1:')).toBe(true);
        expect(decryptSecret(envelope)).toBe(secret);

        // Rotate primary key to k2 while retaining k1 in previous keys
        process.env.HOPPER_ENCRYPTION_PREVIOUS_KEYS = `k1:${process.env.HOPPER_ENCRYPTION_KEY}`;
        process.env.HOPPER_ENCRYPTION_KEY = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
        process.env.HOPPER_ENCRYPTION_KEY_ID = 'k2';

        expect(decryptSecret(envelope)).toBe(secret);

        // Tamper ciphertext
        const tampered = `${envelope.slice(0, -2)}AA`;
        expect(() => decryptSecret(tampered)).toThrow();
        expect(maskSecretValue(secret)).toBe('ghp_••••7890');
      } finally {
        if (prevEnv === undefined) delete process.env.HOPPER_ENCRYPTION_KEY;
        else process.env.HOPPER_ENCRYPTION_KEY = prevEnv;
        if (prevId === undefined) delete process.env.HOPPER_ENCRYPTION_KEY_ID;
        else process.env.HOPPER_ENCRYPTION_KEY_ID = prevId;
        if (prevRing === undefined) delete process.env.HOPPER_ENCRYPTION_PREVIOUS_KEYS;
        else process.env.HOPPER_ENCRYPTION_PREVIOUS_KEYS = prevRing;
      }
    });

    it('scrubs credentials and sensitive keys recursively in telemetry payloads', () => {
      const cleaned = sanitizeTelemetryPayload({
        token: 'secret_abc',
        nested: {
          authorization: 'Bearer header.payload.sig',
          message: 'Failed with postgres://admin:pass123@db.internal:5432/prod',
        },
      }) as any;

      expect(cleaned.token).toBe('[REDACTED]');
      expect(cleaned.nested.authorization).toBe('[REDACTED]');
      expect(cleaned.nested.message).not.toContain('pass123');
      expect(cleaned.nested.message).toContain('[REDACTED_DB_URI]');
    });
  });
});
