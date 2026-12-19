import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../src/db/repositories/failure-signature.repository.js';
import {
  generateEmbedding,
  generateDeterministicEmbedding,
  isDeterministicFallbackEmbedding,
} from '../src/lib/ai/embeddings.js';
import { validateBase64ImageAttachment, AttachmentValidationError } from '../src/lib/feedback/attachment-validator.js';
import { recordTelemetryEvent } from '../src/lib/telemetry/event-recorder.js';
import { dispatchOperationalAlerts } from '../src/lib/observability/alert-dispatch.js';
import { AiBudgetController } from '../src/lib/ai/budget-controller.js';
import { getDatabaseExecutor } from '../src/db/client.js';
import type { DatabaseExecutor } from '../src/db/client.js';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00]);

function captureExecutor(): { executor: DatabaseExecutor; calls: Array<{ sql: string; params: any[] }> } {
  const calls: Array<{ sql: string; params: any[] }> = [];
  const executor: DatabaseExecutor = {
    query: async <T = any>(sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  return { executor, calls };
}

describe('Wave 4 hardening', () => {
  describe('tenant-scoped repository queries', () => {
    it('uses COALESCE for mixed workspace/organization repository ownership', async () => {
      const { executor, calls } = captureExecutor();
      const repo = new RepositoryRepository(executor);
      await repo.listByWorkspaceId('11111111-1111-4111-8111-111111111111');
      expect(calls[0].sql).toContain('COALESCE(r.workspace_id, o.workspace_id) = $1');
      expect(calls[0].sql).not.toContain('OR o.workspace_id = $1');
    });
  });

  describe('attachment validation', () => {
    it('rejects extension spoofing, SVG XSS, traversal, and accepts a valid PNG', () => {
      expect(() =>
        validateBase64ImageAttachment({
          filename: 'payload.html',
          contentBase64: PNG_BYTES.toString('base64'),
        })
      ).toThrow(AttachmentValidationError);

      expect(() =>
        validateBase64ImageAttachment({
          filename: 'evil.png',
          contentBase64: Buffer.from('<svg onload="alert(1)"></svg>').toString('base64'),
        })
      ).toThrow(AttachmentValidationError);

      expect(() =>
        validateBase64ImageAttachment({
          filename: '../escape.png',
          contentBase64: PNG_BYTES.toString('base64'),
        })
      ).toThrow(AttachmentValidationError);

      const ok = validateBase64ImageAttachment({
        filename: 'clip.png',
        contentBase64: PNG_BYTES.toString('base64'),
      });
      expect(ok.detectedContentType).toBe('image/png');
      expect(ok.fileSize).toBe(PNG_BYTES.length);
    });
  });

  describe('telemetry allowlist and payload bounds', () => {
    it('drops unknown events and scrubs/bounds allowed events', async () => {
      const { executor, calls } = captureExecutor();

      await recordTelemetryEvent(
        { eventName: 'attacker.custom_event', category: 'security', status: 'ok' },
        executor
      );
      expect(calls).toHaveLength(0);

      await recordTelemetryEvent(
        {
          eventName: 'security.auth_rate_limited',
          category: 'security',
          status: 'blocked',
          durationMs: Number.POSITIVE_INFINITY,
          attributes: {
            authorization: 'Bearer abc',
            note: 'x'.repeat(2000),
            token: 'secret-value',
          },
        },
        executor
      );
      expect(calls).toHaveLength(1);
      const params = calls[0].params;
      expect(params[3]).toBe('blocked');
      expect(params[4]).toBeNull();
      const attrs = JSON.parse(params[6]);
      expect(attrs.authorization).toBe('[REDACTED]');
      expect(attrs.token).toBe('[REDACTED]');
      expect(attrs.note.length).toBeLessThanOrEqual(500);
    });
  });

  describe('outbound alert SSRF protection', () => {
    it('blocks private/metadata webhook URLs without calling fetch', async () => {
      let fetchCalled = false;
      const fetchImpl = (async () => {
        fetchCalled = true;
        return { ok: true, status: 200 } as Response;
      }) as unknown as typeof fetch;
      const { executor } = captureExecutor();

      const summary = await dispatchOperationalAlerts({
        webhookUrl: 'http://169.254.169.254/latest/meta-data',
        fetchImpl,
        executor,
        alertsOverride: [
          {
            severity: 'critical',
            code: 'TEST_SSRF',
            message: 'test',
            metric: 'test.metric',
            threshold: '1',
            action: 'none',
          },
        ],
      });

      expect(fetchCalled).toBe(false);
      expect(summary.failed).toBe(1);
      expect(summary.delivered).toBe(0);
    }, 10_000);
  });

  describe('embedding vector-space integrity', () => {
    it('marks deterministic embeddings as fallback and excludes them from pgvector writes and search', async () => {
      const deterministic = generateDeterministicEmbedding('AssertionError in auth.spec.ts');
      expect(isDeterministicFallbackEmbedding(deterministic)).toBe(true);

      const viaFallback = await generateEmbedding('AssertionError in auth.spec.ts', { apiKey: 'mock' });
      expect(isDeterministicFallbackEmbedding(viaFallback)).toBe(true);

      const { executor, calls } = captureExecutor();
      const repo = new FailureSignatureRepository(executor);

      await repo.upsert({
        repoId: '11111111-1111-4111-8111-111111111111',
        signatureHash: 'a'.repeat(64),
        normalizedTemplate: 'AssertionError',
        errorCategory: 'test_assertion',
        embedding: viaFallback,
      });
      expect(calls[0].params[5]).toBeNull();

      const before = calls.length;
      const results = await repo.findSimilarByEmbedding(
        '11111111-1111-4111-8111-111111111111',
        viaFallback,
        0.9,
        5
      );
      expect(results).toEqual([]);
      expect(calls.length).toBe(before);
    });
  });

  describe('global/organization budget ledger first-insert race', () => {
    it('creates one active ledger per period under concurrent first reservations', async () => {
      const db = getDatabaseExecutor();
      const orgId = crypto.randomUUID();
      const installationId = Math.floor(Date.now() / 1000) * 1000 + Math.floor(Math.random() * 1000);

      await db.query(
        `INSERT INTO organizations (id, github_installation_id, github_account_login, github_account_type)
         VALUES ($1, $2, $3, 'Organization')`,
        [orgId, installationId, `wave4-budget-${orgId.slice(0, 8)}`]
      );

      try {
        const controller = new AiBudgetController();
        const suffix = crypto.randomUUID();
        const [first, second] = await Promise.all([
          controller.reserveBudget({
            organizationId: orgId,
            idempotencyKey: `wave4_budget_a_${suffix}`,
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
          }),
          controller.reserveBudget({
            organizationId: orgId,
            idempotencyKey: `wave4_budget_b_${suffix}`,
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
          }),
        ]);

        expect(first.allowed).toBe(true);
        expect(second.allowed).toBe(true);

        const ledgers = await db.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ai_budget_ledgers WHERE organization_id = $1 AND is_active = TRUE`,
          [orgId]
        );
        expect(Number(ledgers.rows[0].count)).toBe(1);
      } finally {
        await db.query(`DELETE FROM organizations WHERE id = $1`, [orgId]).catch(() => undefined);
      }
    });
  });
});
