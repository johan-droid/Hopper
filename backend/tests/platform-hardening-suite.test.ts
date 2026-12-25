import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../src/server/index.js';
import { DEFAULT_DEV_JWT_SECRET } from '../src/server/middleware/auth.js';
import {
  compressionMiddleware,
  negotiateCompressionEncoding,
} from '../src/server/middleware/compression.js';
import {
  createTraceContext,
  parseTraceparent,
  tracingMiddleware,
} from '../src/server/middleware/tracing.js';
import { buildPaginationMeta, parsePaginationQuery } from '../src/server/middleware/pagination.js';
import { apiTimeoutMiddleware } from '../src/server/middleware/request-timeout.js';
import { errorHandlerMiddleware } from '../src/server/middleware/error-handler.js';
import { OrganizationRepository } from '../src/db/repositories/organization.repository.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { WorkflowFailureRepository } from '../src/db/repositories/workflow-failure.repository.js';
import { FailureSignatureRepository } from '../src/db/repositories/failure-signature.repository.js';
import { DiagnosticReportRepository } from '../src/db/repositories/diagnostic-report.repository.js';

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
  const sig = crypto.createHmac('sha256', DEFAULT_DEV_JWT_SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

function rawHttpGet(
  port: number,
  path: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('Platform Hardening: Compression, W3C Tracing, Timeouts, Pagination & N+1 Prevention', () => {
  describe('1. Brotli & Gzip compression negotiation and HTTP middleware', () => {
    let compServer: http.Server;
    let compPort: number;

    beforeAll(async () => {
      const mini = express();
      mini.use(tracingMiddleware);
      mini.use(compressionMiddleware({ thresholdBytes: 1024 }));
      mini.use(apiTimeoutMiddleware());

      mini.get('/api/large', (_req, res) => {
        res.json({
          success: true,
          items: Array.from({ length: 40 }, (_, i) => ({
            id: i,
            message: 'Repetitive structured diagnostic payload line for Brotli efficiency',
          })),
        });
      });

      mini.get('/api/small', (_req, res) => {
        res.json({ ok: true });
      });

      mini.get('/api/slow', (_req, res) => {
        const timer = setTimeout(() => {
          if (!res.headersSent) res.json({ slow: true });
        }, 250);
        timer.unref?.();
      });

      mini.use(errorHandlerMiddleware);

      compServer = mini.listen(0);
      await new Promise<void>((resolve) => compServer.once('listening', () => resolve()));
      const addr = compServer.address();
      compPort = typeof addr === 'object' && addr ? addr.port : 0;
    });

    afterAll(async () => {
      if (compServer) {
        await new Promise<void>((resolve) => compServer.close(() => resolve()));
      }
    });

    it('negotiates br over gzip while honoring q=0 opt-outs', () => {
      expect(negotiateCompressionEncoding('gzip, deflate, br')).toBe('br');
      expect(negotiateCompressionEncoding('gzip')).toBe('gzip');
      expect(negotiateCompressionEncoding('br;q=0, gzip;q=0.8')).toBe('gzip');
      expect(negotiateCompressionEncoding('br;q=0, gzip;q=0')).toBeNull();
      expect(negotiateCompressionEncoding(undefined)).toBeNull();
    });

    it('compresses large JSON responses with Brotli (br) when client supports br', async () => {
      const res = await rawHttpGet(compPort, '/api/large', {
        'Accept-Encoding': 'gzip, deflate, br',
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-encoding']).toBe('br');
      expect(String(res.headers.vary || '')).toMatch(/Accept-Encoding/i);

      const decoded = JSON.parse(zlib.brotliDecompressSync(res.body).toString('utf8'));
      expect(decoded.success).toBe(true);
      expect(decoded.items).toHaveLength(40);
      expect(res.body.length).toBeLessThan(600);
    });

    it('falls back to Gzip when client only advertises gzip', async () => {
      const res = await rawHttpGet(compPort, '/api/large', {
        'Accept-Encoding': 'gzip',
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-encoding']).toBe('gzip');
      const decoded = JSON.parse(zlib.gunzipSync(res.body).toString('utf8'));
      expect(decoded.items).toHaveLength(40);
    });

    it('skips compression for small payloads below threshold', async () => {
      const res = await rawHttpGet(compPort, '/api/small', {
        'Accept-Encoding': 'br, gzip',
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-encoding']).toBeUndefined();
      expect(JSON.parse(res.body.toString('utf8'))).toEqual({ ok: true });
    });

    it('propagates incoming W3C traceparent traceId and issues fresh valid spanId', async () => {
      const incomingTraceId = '4bf92f3577b34da6a3ce929d0e0e4736';
      const incomingSpanId = '00f067aa0ba902b7';
      const res = await rawHttpGet(compPort, '/api/small', {
        traceparent: `00-${incomingTraceId}-${incomingSpanId}-01`,
      });
      const responseTraceparent = String(res.headers.traceparent || '');
      const parsed = parseTraceparent(responseTraceparent);
      expect(parsed).not.toBeNull();
      expect(parsed?.traceId).toBe(incomingTraceId);
      expect(parsed?.parentSpanId).not.toBe(incomingSpanId);

      // Invalid all-zero traceparents are rejected cleanly
      expect(parseTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01')).toBeNull();
      const fresh = createTraceContext('invalid-header');
      expect(parseTraceparent(fresh.traceparent)).not.toBeNull();
    });

    it('returns 504 REQUEST_TIMEOUT when an API handler exceeds its request deadline', async () => {
      const res = await rawHttpGet(compPort, '/api/slow', {
        'x-test-request-timeout-ms': '40',
      });
      expect(res.status).toBe(504);
      const body = JSON.parse(res.body.toString('utf8'));
      expect(body.success).toBe(false);
      expect(body.error.code).toBe('REQUEST_TIMEOUT');
    });
  });

  describe('2. Pagination & Multi-Workspace N+1 Elimination (PostgreSQL Integration)', () => {
    const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();
    const tenantAId = `d4d4d4d4-0000-0000-0000-${runSuffix}000001`;
    const tenantBId = `e5e5e5e5-0000-0000-0000-${runSuffix}000002`;
    const tenantAToken = createToken(tenantAId, `n1-owner-${runSuffix}@example.com`);
    const tenantBToken = createToken(tenantBId, `n1-outsider-${runSuffix}@example.com`);

    let server: http.Server;
    let port: number;
    let wsA1Id: string;
    let wsA2Id: string;
    let repoA1: any;
    let repoA2: any;

    beforeAll(async () => {
      const app = createServer();
      server = app.listen(0);
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      const addr = server.address();
      port = typeof addr === 'object' && addr ? addr.port : 0;

      // Ensure profiles exist
      await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
        headers: { Authorization: `Bearer ${tenantAToken}` },
      });
      await fetch(`http://127.0.0.1:${port}/api/user/profile`, {
        headers: { Authorization: `Bearer ${tenantBToken}` },
      });

      const createWs = async (name: string) => {
        const res = await fetch(`http://127.0.0.1:${port}/api/workspaces`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tenantAToken}`,
          },
          body: JSON.stringify({ name, type: 'organization', isPublic: false }),
        });
        const data = (await res.json()) as any;
        return data.workspace.id as string;
      };

      wsA1Id = await createWs(`Perf WS1 ${runSuffix}`);
      wsA2Id = await createWs(`Perf WS2 ${runSuffix}`);

      const orgRepo = new OrganizationRepository();
      const repoRepo = new RepositoryRepository();
      const failureRepo = new WorkflowFailureRepository();
      const sigRepo = new FailureSignatureRepository();
      const reportRepo = new DiagnosticReportRepository();

      const org1 = await orgRepo.upsert({
        githubInstallationId: Number(`81${runSuffix}`),
        githubAccountLogin: `perf-org-1-${runSuffix}`,
        githubAccountType: 'Organization',
        plan: 'free',
        workspaceId: wsA1Id,
      });
      const org2 = await orgRepo.upsert({
        githubInstallationId: Number(`82${runSuffix}`),
        githubAccountLogin: `perf-org-2-${runSuffix}`,
        githubAccountType: 'Organization',
        plan: 'free',
        workspaceId: wsA2Id,
      });

      repoA1 = await repoRepo.upsert({
        orgId: org1.id,
        githubRepoId: Number(`91${runSuffix}`),
        fullName: `perf-org-1/alpha-${runSuffix}`,
        defaultBranch: 'main',
        workspaceId: wsA1Id,
      });
      repoA2 = await repoRepo.upsert({
        orgId: org2.id,
        githubRepoId: Number(`92${runSuffix}`),
        fullName: `perf-org-2/beta-${runSuffix}`,
        defaultBranch: 'main',
        workspaceId: wsA2Id,
      });

      const baseNum = Number(runSuffix);
      const sig1 = await sigRepo.upsert({
        repoId: repoA1.id,
        signatureHash: `sha256:perf-${runSuffix}-1`,
        normalizedTemplate: 'AssertionError: expected 200 to equal 500',
        errorCategory: 'test_assertion',
      });
      const f1 = await failureRepo.create({
        repoId: repoA1.id,
        signatureId: sig1.id,
        githubRunId: baseNum * 10 + 1,
        githubJobId: baseNum * 100 + 1,
        workflowName: 'CI',
        jobName: 'unit',
        commitSha: '1111111111111111111111111111111111111111',
        branch: 'main',
        sanitizedLogSnippet: 'Error 1',
      });
      const f2 = await failureRepo.create({
        repoId: repoA1.id,
        signatureId: sig1.id,
        githubRunId: baseNum * 10 + 2,
        githubJobId: baseNum * 100 + 2,
        workflowName: 'CI',
        jobName: 'integration',
        commitSha: '2222222222222222222222222222222222222222',
        branch: 'main',
        sanitizedLogSnippet: 'Error 2',
      });

      await reportRepo.create({
        failureId: f1.id,
        rootCauseClues: 'Diagnosis clue 1',
        relevantLogLines: [],
        suggestedNextCheck: 'Check 1',
        llmModelUsed: 'mock-test',
      });
      await reportRepo.create({
        failureId: f2.id,
        rootCauseClues: 'Diagnosis clue 2',
        relevantLogLines: [],
        suggestedNextCheck: 'Check 2',
        llmModelUsed: 'mock-test',
      });
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('validates pagination helpers and bounds', () => {
      expect(parsePaginationQuery({}, 50, 200)).toEqual({
        limit: 50,
        offset: 0,
        requested: false,
      });
      expect(parsePaginationQuery({ limit: '10', offset: '20' }, 50, 200)).toEqual({
        limit: 10,
        offset: 20,
        requested: true,
      });
      expect(buildPaginationMeta({ limit: 10, offset: 0, requested: true }, 25)).toEqual({
        limit: 10,
        offset: 0,
        total: 25,
        hasMore: true,
      });
      expect(() => parsePaginationQuery({ limit: '-5' })).toThrow();
    });

    it('lists repositories across all user workspaces via single query with failure_count and pagination', async () => {
      const resAll = await fetch(`http://127.0.0.1:${port}/api/repositories`, {
        headers: { Authorization: `Bearer ${tenantAToken}` },
      });
      expect(resAll.status).toBe(200);
      const bodyAll = (await resAll.json()) as any;
      expect(bodyAll.success).toBe(true);
      const names = bodyAll.repositories.map((r: any) => r.full_name);
      expect(names).toContain(repoA1.full_name);
      expect(names).toContain(repoA2.full_name);

      const alpha = bodyAll.repositories.find((r: any) => r.id === repoA1.id);
      const beta = bodyAll.repositories.find((r: any) => r.id === repoA2.id);
      expect(alpha.failure_count).toBe(2);
      expect(beta.failure_count).toBe(0);

      const resPaged = await fetch(`http://127.0.0.1:${port}/api/repositories?limit=1&offset=0`, {
        headers: { Authorization: `Bearer ${tenantAToken}` },
      });
      expect(resPaged.status).toBe(200);
      const bodyPaged = (await resPaged.json()) as any;
      expect(bodyPaged.repositories).toHaveLength(1);
      expect(bodyPaged.pagination).toMatchObject({
        limit: 1,
        offset: 0,
        total: 2,
        hasMore: true,
      });
    });

    it('serves batched paginated GET /api/workspaces/:id/failures and rejects cross-tenant access', async () => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/workspaces/${wsA1Id}/failures?limit=1&offset=0`,
        { headers: { Authorization: `Bearer ${tenantAToken}` } }
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
      expect(data.workspaceId).toBe(wsA1Id);
      expect(data.failures).toHaveLength(1);
      expect(data.failures[0].repoFullName).toBe(repoA1.full_name);
      expect(data.pagination).toEqual({
        limit: 1,
        offset: 0,
        total: 2,
        hasMore: true,
      });

      const outsiderRes = await fetch(
        `http://127.0.0.1:${port}/api/workspaces/${wsA1Id}/failures`,
        { headers: { Authorization: `Bearer ${tenantBToken}` } }
      );
      expect(outsiderRes.status).toBe(403);
    });

    it('paginates /api/repositories/:repoId/failures and /api/diagnose/history', async () => {
      const failRes = await fetch(
        `http://127.0.0.1:${port}/api/repositories/${repoA1.id}/failures?limit=1&offset=1`,
        { headers: { Authorization: `Bearer ${tenantAToken}` } }
      );
      expect(failRes.status).toBe(200);
      const failJson = (await failRes.json()) as any;
      expect(failJson.failures).toHaveLength(1);
      expect(failJson.pagination).toEqual({
        limit: 1,
        offset: 1,
        total: 2,
        hasMore: false,
      });

      const diagRes = await fetch(
        `http://127.0.0.1:${port}/api/diagnose/history?workspaceId=${wsA1Id}&limit=1&offset=0`,
        { headers: { Authorization: `Bearer ${tenantAToken}` } }
      );
      expect(diagRes.status).toBe(200);
      const diagJson = (await diagRes.json()) as any;
      expect(diagJson.diagnoses).toHaveLength(1);
      expect(diagJson.pagination).toEqual({
        limit: 1,
        offset: 0,
        total: 2,
        hasMore: true,
      });
    });

    it('includes CORS Access-Control-Expose-Headers for traceparent', async () => {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      expect(res.headers.get('access-control-expose-headers')).toContain('traceparent');
      expect(parseTraceparent(res.headers.get('traceparent') || undefined)).not.toBeNull();
    });
  });
});
