import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scrubSecrets } from '../src/lib/parser/secret-scrubber.js';
import { normalizeFailureLog } from '../src/lib/parser/ci-log-pipeline.js';
import { resolveDiagnosisCache } from '../src/lib/ai/diagnosis/diagnosis-cache.js';
import { IntelligenceEngine } from '../src/engine/intelligence/intelligence.engine.js';
import { FailureSignatureRepository } from '../src/db/repositories/failure-signature.repository.js';
import { DiagnosticReportRepository } from '../src/db/repositories/diagnostic-report.repository.js';
import { QuotaManager } from '../src/lib/ai/gateway/usage/quota-manager.js';
import { AiGateway } from '../src/lib/ai/gateway/gateway.js';
import { Bulkhead } from '../src/lib/ai/gateway/resilience/bulkhead.js';
import { CircuitBreaker } from '../src/lib/ai/gateway/resilience/circuit-breaker.js';
import { ToolRegistry } from '../src/lib/ai/gateway/orchestration/tool-registry.js';
import { OutputValidator } from '../src/lib/ai/gateway/orchestration/output-validator.js';
import { verifyDiagnosisGrounding } from '../src/lib/ai/diagnosis/grounding-validator.js';
import { synthesizeDeterministicDiagnosis } from '../src/lib/ai/diagnosis/deterministic-fallback.js';
import { DiagnosisOutputSchema, type DiagnosisContext } from '../src/lib/ai/diagnose.js';
import type { DatabaseExecutor } from '../src/db/client.js';
import { z } from 'zod';

const sampleDiagnosis = {
  error_category: 'test_assertion',
  root_cause_clues: 'Assertion mismatch on auth status.',
  likely_flaky_test: { test_name: 'auth > login', is_likely_flaky: false, reasoning: 'Deterministic.' },
  relevant_log_lines: [
    { line_number: 1, content: 'FAIL src/auth.spec.ts', explanation: 'Failure header' },
    { line_number: 2, content: 'AssertionError: expected 200 to equal 401', explanation: 'Assertion' },
    { line_number: 3, content: 'Process completed with exit code 1', explanation: 'Exit' },
  ],
  suggested_next_check: 'Inspect auth middleware.',
  local_repro_command: 'npx vitest run src/auth.spec.ts',
};

const sampleContext: DiagnosisContext = {
  workflowName: 'CI',
  jobName: 'test',
  stepName: 'unit',
  exitCode: 1,
  commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
  modifiedFiles: [],
  historicalStats: {
    totalOccurrences: 1,
    uniquePrsAffected: 1,
    sameShaRetryPasses: 0,
    computedFlakinessScore: 0,
  },
  slicedLogSnippet: '[L1] FAIL src/auth.spec.ts\n[L2] AssertionError: expected 200 to equal 401\n[L3] Process completed with exit code 1',
};

describe('Wave 3 hardening', () => {
  describe('secret scrubbing and bounded parsing', () => {
    it('scrubs API key headers, service role keys, and token families', () => {
      const githubOauth = ['gho_', 'a'.repeat(30)].join('');
      const githubServer = ['ghs_', 'b'.repeat(30)].join('');
      const fineGrained = ['github_pat_', 'c'.repeat(30)].join('');
      const raw = [
        `x-api-key: very-secret-header-value`,
        `SUPABASE_SERVICE_ROLE_KEY=service-role-value-123`,
        `tokens ${githubOauth} ${githubServer} ${fineGrained}`,
      ].join('\n');
      const clean = scrubSecrets(raw);
      expect(clean).not.toContain('very-secret-header-value');
      expect(clean).not.toContain('service-role-value-123');
      expect(clean).not.toContain('gho_');
      expect(clean).not.toContain('ghs_');
      expect(clean).not.toContain('github_pat_');
      expect(clean).toContain('[REDACTED_AUTH_CREDENTIAL]');
      expect(clean).toContain('[REDACTED_SECRET]');
    });

    it('bounds private-key scans without an END marker and oversized logs', () => {
      const unterminated = `-----BEGIN RSA PRIVATE KEY-----\n${`${'A'.repeat(1000)}\n`.repeat(100)}`;
      let start = performance.now();
      expect(scrubSecrets(unterminated)).not.toContain('[REDACTED_PRIVATE_KEY]');
      expect(performance.now() - start).toBeLessThan(100);

      const token = ['ghp_', 'z'.repeat(30)].join('');
      const hugeLog = `${'noise\n'.repeat(100_000)}FAIL src/a.spec.ts\nTOKEN=${token}\n${'tail\n'.repeat(100_000)}`;
      start = performance.now();
      const normalized = normalizeFailureLog(hugeLog, 'build', 'test');
      expect(performance.now() - start).toBeLessThan(500);
      expect(normalized.sliced.cleanedSnippet).not.toContain(token);
      expect(normalized.sliced.cleanedSnippet).not.toContain('ghp_');
    });
  });

  describe('tenant-scoped diagnosis cache', () => {
    it('never returns a cached diagnosis for another scope even when the hash matches', () => {
      const now = Date.now();
      const candidate = {
        value: { rootCause: 'private repo root cause' },
        signatureHash: 'a'.repeat(64),
        scopeKey: 'repo-a',
        lastSeenAt: new Date(now),
      };
      expect(
        resolveDiagnosisCache({
          signatureHash: 'a'.repeat(64),
          scopeKey: 'repo-b',
          exact: candidate,
          similar: [{ ...candidate, similarity: 0.99 }],
          now,
        }),
      ).toBeNull();
      expect(
        resolveDiagnosisCache({
          signatureHash: 'a'.repeat(64),
          exact: candidate,
          now,
        }),
      ).toBeNull();
      expect(
        resolveDiagnosisCache({
          signatureHash: 'a'.repeat(64),
          scopeKey: 'repo-a',
          exact: candidate,
          now,
        }),
      ).toBe(candidate);
    });

    it('does not treat an old cached diagnosis as fresh after the signature timestamp is bumped', async () => {
      const old = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const row = {
        id: 'sig-1',
        signature_hash: 'a'.repeat(64),
        test_identifier: 'unit',
        error_category: 'test_assertion',
        cached_root_cause: 'old cached cause',
        cached_next_check: 'old check',
        total_occurrences: 1,
        same_sha_retry_passes: 0,
        unique_prs_affected: 1,
        main_branch_occurrences: 0,
        last_seen_at: old,
      };
      const repo = {
        findByHash: async () => row,
        incrementOccurrence: async () => ({ ...row, total_occurrences: 2, last_seen_at: new Date() }),
        updateFlakinessAndCache: async () => row,
      } as unknown as FailureSignatureRepository;
      const result = await new IntelligenceEngine(repo).correlateFailure({
        repoId: 'repo-a',
        workflowName: 'CI',
        jobName: 'unit',
        stepName: 'test',
        evidence: {
          cleanedSnippet: 'AssertionError: expected 1 to equal 2',
          detectedTestIdentifier: 'testA',
          detectedExitCode: 1,
          highlightedLines: [],
          scrubbedSecretCount: 0,
        },
        isMainBranch: false,
        modifiedFiles: [],
      });
      expect(result.intelligence.isCached).toBe(false);
    });

    it('filters vector/signature lookups by repository and workspace report queries by coalesced tenant', async () => {
      let lastSql = '';
      let lastParams: any[] = [];
      const executor: DatabaseExecutor = {
        query: async <T = any>(sql: string, params: any[] = []) => {
          lastSql = sql;
          lastParams = params;
          return { rows: [], rowCount: 0 } as any;
        },
      };
      const sigRepo = new FailureSignatureRepository(executor);
      await sigRepo.findSimilarByEmbedding('repo-a', [0.1, 0.2], 0.9, 5);
      expect(lastSql).toContain('repo_id = $1');
      expect(lastParams[0]).toBe('repo-a');

      const reportRepo = new DiagnosticReportRepository(executor);
      await reportRepo.listRecentForWorkspace('ws-a', 10);
      expect(lastSql).toContain('COALESCE(r.workspace_id, o.workspace_id) = $1');
      expect(lastSql).not.toContain('OR o.workspace_id = $1');
    });
  });

  describe('gateway deadline, resilience and validation', () => {
    it('caps total time across retries and failover with one overall deadline', async () => {
      const gateway = new AiGateway({
        env: {
          AI_PROVIDER: 'groq',
          AI_ROUTING_MODE: 'single',
          GROQ_API_KEY: 'fixture-groq-deadline-key',
          AI_ENABLE_NVIDIA_NIM: 'false',
          AI_ENABLE_PAID_FALLBACK: 'false',
          AI_MAX_RETRIES: '2',
          AI_REQUEST_TIMEOUT_MS: '5000',
          AI_OVERALL_DEADLINE_MS: '60',
        },
        telemetry: { record: () => {}, recent: () => [] },
        adapters: {
          groq: {
            id: 'groq',
            name: 'Groq',
            // Ignores AbortSignal on purpose; gateway must still resolve quickly.
            execute: vi.fn((): Promise<never> => new Promise<never>(() => {})),
          },
        },
      });

      const started = Date.now();
      const output = await gateway.execute(
        'failure.diagnose',
        sampleContext,
        { skipBudget: true },
        () => sampleDiagnosis,
      ) as any;
      expect(Date.now() - started).toBeLessThan(1000);
      expect(output.provider).toBe('deterministic');
      expect(output.failureCodes).toContain('timeout');
    });

    it('releases bulkhead permits on throw and gates half-open probes', async () => {
      const bulkhead = new Bulkhead('groq', 1);
      await expect(bulkhead.run(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
      expect(bulkhead.activeCount).toBe(0);

      let now = 1000;
      const breaker = new CircuitBreaker('groq', {
        failureThreshold: 1,
        openMs: 100,
        maxHalfOpenProbes: 1,
        now: () => now,
      });
      breaker.onFailure();
      expect(breaker.snapshot().state).toBe('open');
      now += 101;
      expect(breaker.tryAcquire()).toBe(true);
      expect(breaker.tryAcquire()).toBe(false);
      breaker.releaseProbe();
      expect(breaker.tryAcquire()).toBe(true);
    });

    it('rejects oversized tool arguments and respects workflow abort', async () => {
      const registry = new ToolRegistry();
      const echo = z.object({ value: z.string() });
      registry.register({
        name: 'echo',
        description: 'echo',
        inputSchema: echo,
        outputSchema: echo,
        execute: async (args) => args,
      });
      const oversized = JSON.stringify({ value: 'a'.repeat(11_000) });
      const tooBig = await registry.executeTool('echo', oversized);
      expect(tooBig.success).toBe(false);
      expect(tooBig.error).toContain('10KB');

      const controller = new AbortController();
      controller.abort();
      const aborted = await registry.executeTool('echo', '{"value":"ok"}', { signal: controller.signal });
      expect(aborted.success).toBe(false);
      expect(aborted.error).toContain('aborted');
    });

    it('rejects malformed output for repair and labels deterministic output as fallback', () => {
      const malformed = OutputValidator.validateDiagnosisOutput('{"error_category":', sampleContext.slicedLogSnippet);
      expect(malformed.isValid).toBe(false);
      expect(malformed.requiresRepair).toBe(true);

      const output = DiagnosisOutputSchema.parse({
        ...sampleDiagnosis,
        relevant_log_lines: [
          { line_number: 1, content: 'invented line one', explanation: 'Unmatched' },
          { line_number: 2, content: 'invented line two', explanation: 'Unmatched' },
          { line_number: 3, content: 'invented line three', explanation: 'Unmatched' },
        ],
      });
      const grounded = verifyDiagnosisGrounding(output, sampleContext.slicedLogSnippet);
      expect(grounded.grounding_verified).toBe(false);
      expect(grounded.confidence.score).toBeLessThanOrEqual(20);

      const deterministic = synthesizeDeterministicDiagnosis(sampleContext);
      expect(deterministic.telemetry?.provider).toBe('deterministic');
      expect(deterministic.telemetry?.isFallback).toBe(true);
      expect(deterministic.telemetry?.fallbackReason).toBeTruthy();
      expect(deterministic.confidence.reasoning.toLowerCase()).toContain('heuristic');
    });
  });

  describe('post-0028 budget schema alignment', () => {
    it('uses only live budget schema columns and no commercial quota fields', () => {
      const read = (relative: string) =>
        fs.readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
      const budget = read('../src/lib/ai/budget-controller.ts');
      const quota = read('../src/lib/ai/gateway/usage/quota-manager.ts');
      const gateway = read('../src/lib/ai/gateway/gateway.ts');
      const combined = `${budget}\n${quota}\n${gateway}`;
      expect(combined).not.toMatch(/monthly_run_limit|runs_used_this_period|billing_period_reset_at|stripe_|plan_tier/i);
      expect(budget).toContain('organization_ai_budget_settings');
      expect(budget).toContain('monthly_limit_usd');
      expect(budget).toContain('nominal_cap_usd');
    });

    it('fails closed when the budget ledger is unavailable', async () => {
      const fakeBudget = {
        reserveBudget: vi.fn().mockRejectedValue(new Error('connect failed postgres://user:pass@db.local/app')),
      } as any;
      const decision = await new QuotaManager(fakeBudget).reserve('groq', 'openai/gpt-oss-120b');
      expect(decision.allowed).toBe(false);
      expect(decision.code).toBe('ledger_unavailable');
      expect(decision.reason).not.toContain('pass');
    });
  });
});
