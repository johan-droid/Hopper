/**
 * Batch 3 AI Gateway hardening adversarial tests.
 *
 * Covers:
 *  - QuotaManager typed diagnostics (budget_exceeded vs ledger_unavailable)
 *  - Concurrent budget reservations cannot overspend; failures reconcile ledger
 *  - Permanent HTTP errors fail fast without retries or secret leakage
 *  - Transient 429/503 errors retry bounded and fail over with full telemetry
 *  - Hung provider timeout aborts and releases the bulkhead slot
 *  - Circuit breaker opens on failures, short-circuits, half-open probe bounds
 *  - Deterministic fallback records exact reason, providers, and failure codes
 *  - Orchestrator/tool bounds terminate cleanly
 */

import crypto from 'node:crypto';
import { describe, it, expect, afterAll, vi } from 'vitest';
import { z } from 'zod';
import { AiGateway } from '../src/lib/ai/gateway/gateway.js';
import { AgentOrchestrator } from '../src/lib/ai/gateway/orchestration/agent-orchestrator.js';
import { ToolRegistry } from '../src/lib/ai/gateway/orchestration/tool-registry.js';
import { QuotaManager } from '../src/lib/ai/gateway/usage/quota-manager.js';
import { AiBudgetController } from '../src/lib/ai/budget-controller.js';
import { ProviderError } from '../src/lib/ai/gateway/contracts.js';
import { CircuitBreaker } from '../src/lib/ai/gateway/resilience/circuit-breaker.js';
import { Bulkhead } from '../src/lib/ai/gateway/resilience/bulkhead.js';
import { getDatabaseExecutor } from '../src/db/client.js';
import type { DiagnosisContext } from '../src/lib/ai/diagnose.js';
import type { TelemetryRecord, TelemetrySink } from '../src/lib/ai/gateway/telemetry.js';

const sampleDiagnosis = {
  error_category: 'test_assertion',
  summary: 'Vitest assertion failed on status code',
  root_cause_clues: 'Endpoint returned 401 Unauthorized instead of 200 OK.',
  confirmed_observations: ['Failed at line 12 with status code 401.'],
  alternative_hypotheses: ['Token expired prematurely.'],
  confidence: {
    level: 'high',
    score: 90,
    reasoning: 'Explicit assertion error in test stack trace.',
  },
  likely_flaky_test: {
    test_name: 'Auth > login > valid user returns 200',
    is_likely_flaky: false,
    reasoning: 'Deterministic response code mismatch.',
  },
  relevant_log_lines: [
    { line_number: 10, content: 'FAIL src/auth/login.spec.ts', explanation: 'Test file failure header' },
    { line_number: 11, content: 'AssertionError: expected 401 to be 200', explanation: 'Failed assertion comparison' },
    { line_number: 12, content: 'at src/auth/login.spec.ts:45:12', explanation: 'Stack trace frame' },
  ],
  suggested_next_check: 'Verify auth middleware token validation logic.',
  verification_steps: ['npm test src/auth/login.spec.ts'],
  local_repro_command: 'npx vitest run src/auth/login.spec.ts',
  uncertainty_warnings: [],
};

const sampleContext: DiagnosisContext = {
  workflowName: 'CI Workflow',
  jobName: 'test',
  stepName: 'Run Vitest',
  exitCode: 1,
  commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
  modifiedFiles: ['src/auth/login.ts'],
  historicalStats: {
    totalOccurrences: 3,
    uniquePrsAffected: 1,
    sameShaRetryPasses: 0,
    computedFlakinessScore: 10,
  },
  slicedLogSnippet:
    '[L10] FAIL src/auth/login.spec.ts\n[L11] AssertionError: expected 401 to be 200\n[L12] at src/auth/login.spec.ts:45:12',
};

function createTelemetrySink(): { records: TelemetryRecord[]; sink: TelemetrySink } {
  const records: TelemetryRecord[] = [];
  return {
    records,
    sink: {
      record: (entry) => records.push(entry),
      recent: (limit = 50) => records.slice(-limit),
    },
  };
}

function okCompletion(content: string, model: string, prompt = 120, completion = 60): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: prompt, completion_tokens: completion },
      model,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('Batch 3 AI Gateway Hardening', () => {
  describe('QuotaManager typed diagnostics & reconciliation', () => {
    it('distinguishes budget_exceeded from ledger_unavailable and redacts ledger errors', async () => {
      const exceededBudget = {
        reserveBudget: vi.fn().mockResolvedValue({
          allowed: false,
          reservedAmountUsd: 0,
          currentSpendUsd: 475,
          effectiveAvailableUsd: 0,
          rejectionReason: 'NOMINAL_BUDGET_CAP_EXCEEDED: committed exceeds cap',
        }),
      } as unknown as AiBudgetController;
      const exceeded = await new QuotaManager(exceededBudget).reserve(
        'groq',
        'openai/gpt-oss-120b',
        { idempotencyKey: 'hardening-budget-exceeded' },
      );
      expect(exceeded.allowed).toBe(false);
      expect(exceeded.code).toBe('budget_exceeded');
      expect(exceeded.reason).toContain('NOMINAL_BUDGET_CAP_EXCEEDED');

      const unavailableBudget = {
        reserveBudget: vi
          .fn()
          .mockRejectedValue(new Error('connect failed postgres://admin:topsecret@db.local:5432/hopper')),
      } as unknown as AiBudgetController;
      const unavailable = await new QuotaManager(unavailableBudget).reserve(
        'groq',
        'openai/gpt-120b-instruct',
        { idempotencyKey: 'hardening-budget-unavailable' },
      );
      expect(unavailable.allowed).toBe(false);
      expect(unavailable.code).toBe('ledger_unavailable');
      expect(unavailable.reason).toContain('ledger_unavailable');
      expect(unavailable.reason).not.toContain('topsecret');
      expect(unavailable.reason).not.toContain('postgres://');
    });

    it('routes confirmed-zero failures to markFailedZero and timeouts to markUsageUnknown', async () => {
      const markFailedZero = vi.fn().mockResolvedValue(undefined);
      const markUsageUnknown = vi.fn().mockResolvedValue(undefined);
      const fakeBudget = {
        reserveBudget: vi.fn(),
        markSubmitted: vi.fn(),
        settleReservation: vi.fn(),
        markFailedZero,
        markUsageUnknown,
      } as unknown as AiBudgetController;
      const quota = new QuotaManager(fakeBudget);

      await quota.accountFailure('res-auth', 'auth', '401 unauthorized');
      await quota.accountFailure('res-timeout', 'timeout', 'socket timed out');
      expect(markFailedZero).toHaveBeenCalledWith('res-auth', '401 unauthorized');
      expect(markUsageUnknown).toHaveBeenCalledWith('res-timeout', 'socket timed out');
    });

    it('reconciles gateway reservation on auth failure vs timeout through the sole quota boundary', async () => {
      const ids = ['res-auth-gateway', 'res-timeout-gateway'];
      let index = 0;
      const markFailedZero = vi.fn().mockResolvedValue(undefined);
      const markUsageUnknown = vi.fn().mockResolvedValue(undefined);
      const markSubmitted = vi.fn().mockResolvedValue(undefined);
      const fakeBudget = {
        reserveBudget: vi.fn().mockImplementation(async () => ({
          allowed: true,
          reservationId: ids[index++],
          reservedAmountUsd: 0.015,
          currentSpendUsd: 0.015,
          effectiveAvailableUsd: 474.985,
        })),
        markSubmitted,
        settleReservation: vi.fn().mockResolvedValue(0.001),
        markFailedZero,
        markUsageUnknown,
      } as unknown as AiBudgetController;
      const quota = new QuotaManager(fakeBudget);
      const secret = 'gsk_gateway_reconcile_secret_123456';
      const env = {
        AI_PROVIDER: 'groq',
        AI_ROUTING_MODE: 'single',
        AI_ENABLE_NVIDIA_NIM: 'false',
        AI_ENABLE_PAID_FALLBACK: 'false',
        GROQ_API_KEY: secret,
        AI_MAX_RETRIES: '0',
      };

      const authGateway = new AiGateway({
        env,
        quota,
        telemetry: createTelemetrySink().sink,
        adapters: {
          groq: {
            id: 'groq',
            name: 'Groq',
            execute: vi.fn().mockRejectedValue(
              new ProviderError({
                message: `groq: HTTP 401 Bearer ${secret}`,
                provider: 'groq',
                model: 'openai/gpt-oss-120b',
                errorClass: 'auth',
                status: 401,
              }),
            ),
          },
        },
      });
      const authResult = await authGateway.execute(
        'failure.diagnose',
        sampleContext,
        {},
        () => sampleDiagnosis,
      );
      expect(authResult.provider).toBe('deterministic');
      expect(markSubmitted).toHaveBeenCalledWith('res-auth-gateway');
      expect(markFailedZero).toHaveBeenCalledWith(
        'res-auth-gateway',
        expect.stringContaining('HTTP 401'),
      );
      expect(JSON.stringify(authResult)).not.toContain(secret);

      const timeoutGateway = new AiGateway({
        env,
        quota,
        telemetry: createTelemetrySink().sink,
        adapters: {
          groq: {
            id: 'groq',
            name: 'Groq',
            execute: vi.fn().mockRejectedValue(
              new ProviderError({
                message: 'groq: timed out after 30ms',
                provider: 'groq',
                model: 'openai/gpt-oss-120b',
                errorClass: 'timeout',
              }),
            ),
          },
        },
      });
      const timeoutResult = await timeoutGateway.execute(
        'failure.diagnose',
        sampleContext,
        {},
        () => sampleDiagnosis,
      );
      expect(timeoutResult.provider).toBe('deterministic');
      expect(markUsageUnknown).toHaveBeenCalledWith(
        'res-timeout-gateway',
        expect.stringContaining('timed out'),
      );
      expect(markFailedZero).toHaveBeenCalledTimes(1);
    });
  });

  describe('Durable budget ledger concurrency & reconciliation', () => {
    const controller = new AiBudgetController();
    const db = getDatabaseExecutor();
    let ledgerId: string | null = null;
    let snapshot: {
      settled_spend_usd: string;
      reserved_spend_usd: string;
      uncertain_spend_usd: string;
    } | null = null;

    afterAll(async () => {
      await db.query(`DELETE FROM ai_cost_reservations WHERE idempotency_key LIKE 'hardening_%'`);
      if (ledgerId && snapshot) {
        await db.query(
          `UPDATE ai_budget_ledgers
           SET settled_spend_usd = $1, reserved_spend_usd = $2, uncertain_spend_usd = $3, updated_at = NOW()
           WHERE id = $4`,
          [
            snapshot.settled_spend_usd,
            snapshot.reserved_spend_usd,
            snapshot.uncertain_spend_usd,
            ledgerId,
          ],
        );
      }
    });

    it('serializes concurrent reservations so they cannot overspend remaining budget and reconciles failures', async () => {
      const existing = await db.query<any>(
        `SELECT id, settled_spend_usd, reserved_spend_usd, uncertain_spend_usd, nominal_cap_usd
         FROM ai_budget_ledgers
         WHERE organization_id IS NULL AND is_active = TRUE
         ORDER BY period_start DESC LIMIT 1`,
      );
      let ledger = existing.rows[0];
      if (!ledger) {
        const inserted = await db.query<any>(
          `INSERT INTO ai_budget_ledgers (period_start, period_end, budget_limit_usd, nominal_cap_usd)
           VALUES (date_trunc('month', NOW()), date_trunc('month', NOW()) + INTERVAL '1 month', 500.0000, 475.0000)
           RETURNING id, settled_spend_usd, reserved_spend_usd, uncertain_spend_usd, nominal_cap_usd`,
        );
        ledger = inserted.rows[0];
      }
      ledgerId = ledger.id;
      snapshot = {
        settled_spend_usd: ledger.settled_spend_usd,
        reserved_spend_usd: ledger.reserved_spend_usd,
        uncertain_spend_usd: ledger.uncertain_spend_usd,
      };

      // Only $0.025 remains below the $475.00 nominal cap: room for exactly one $0.015 reservation.
      const cap = Number(ledger.nominal_cap_usd);
      await db.query(
        `UPDATE ai_budget_ledgers
         SET settled_spend_usd = $1, reserved_spend_usd = 0, uncertain_spend_usd = 0, updated_at = NOW()
         WHERE id = $2`,
        [cap - 0.025, ledger.id],
      );

      const suffix = crypto.randomUUID();
      const [first, second] = await Promise.all([
        controller.reserveBudget({
          idempotencyKey: `hardening_conc_a_${suffix}`,
          provider: 'groq',
          model: 'openai/gpt-oss-120b',
        }),
        controller.reserveBudget({
          idempotencyKey: `hardening_conc_b_${suffix}`,
          provider: 'groq',
          model: 'openai/gpt-oss-120b',
        }),
      ]);
      const allowed = [first, second].filter((r) => r.allowed);
      const rejected = [first, second].filter((r) => !r.allowed);
      expect(allowed).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].rejectionReason).toContain('NOMINAL_BUDGET_CAP_EXCEEDED');

      const reservedId = allowed[0].reservationId!;
      await controller.markFailedZero(reservedId, 'provider 401 permanent auth failure');
      const afterRefund = await controller.getActiveLedger();
      expect(afterRefund!.reservedSpendUsd).toBeCloseTo(0, 5);
      const refunded = await db.query<any>(
        `SELECT status, actual_cost_usd FROM ai_cost_reservations WHERE id = $1`,
        [reservedId],
      );
      expect(refunded.rows[0].status).toBe('failed_confirmed_zero');
      expect(parseFloat(refunded.rows[0].actual_cost_usd)).toBe(0);

      // Reset to the same remaining headroom and verify timeout reconciliation.
      await db.query(
        `UPDATE ai_budget_ledgers
         SET settled_spend_usd = $1, reserved_spend_usd = 0, uncertain_spend_usd = 0, updated_at = NOW()
         WHERE id = $2`,
        [cap - 0.025, ledger.id],
      );
      const timedOut = await controller.reserveBudget({
        idempotencyKey: `hardening_timeout_${suffix}`,
        provider: 'openai',
        model: 'gpt-4o-mini',
      });
      expect(timedOut.allowed).toBe(true);
      await controller.markSubmitted(timedOut.reservationId!);
      await controller.markUsageUnknown(timedOut.reservationId!, 'provider request timed out');
      const afterTimeout = await controller.getActiveLedger();
      expect(afterTimeout!.reservedSpendUsd).toBeCloseTo(0, 5);
      expect(afterTimeout!.uncertainSpendUsd).toBeCloseTo(0.015, 5);
      const unknownRow = await db.query<any>(
        `SELECT status FROM ai_cost_reservations WHERE id = $1`,
        [timedOut.reservationId],
      );
      expect(unknownRow.rows[0].status).toBe('usage_unknown');
    });
  });

  describe('Provider fail-fast, retries, failover, and secret safety', () => {
    const secret = 'gsk_hardening_secret_key_1234567890';

    it('fails fast on permanent 400/401/403 errors with zero retries and no key leakage', async () => {
      for (const status of [400, 401, 403]) {
        const fetchMock = vi.fn().mockResolvedValue(
          new Response(`upstream rejected key ${secret} Authorization: Bearer ${secret}`, { status }),
        );
        const telemetry = createTelemetrySink();
        const gateway = new AiGateway({
          env: {
            AI_PROVIDER: 'groq',
            AI_ROUTING_MODE: 'single',
            AI_ENABLE_NVIDIA_NIM: 'false',
            AI_ENABLE_PAID_FALLBACK: 'false',
            GROQ_API_KEY: secret,
            AI_MAX_RETRIES: '2',
            AI_RETRY_INITIAL_DELAY_MS: '1',
          },
          fetchImpl: fetchMock as unknown as typeof fetch,
          telemetry: telemetry.sink,
        });

        const result = await gateway.execute(
          'failure.diagnose',
          sampleContext,
          { skipBudget: true },
          () => sampleDiagnosis,
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(result.provider).toBe('deterministic');
        expect(result.failureCodes.length).toBeGreaterThan(0);
        expect(result.fallbackReason).toMatch(/groq/);
        expect(JSON.stringify(result)).not.toContain(secret);
        expect(JSON.stringify(result)).not.toContain('Authorization');
        const record = telemetry.records[telemetry.records.length - 1];
        expect(JSON.stringify(record)).not.toContain(secret);
        expect(JSON.stringify(record)).not.toContain('Bearer');
      }

      const fetchMock = vi.fn().mockResolvedValue(new Response('unauthorized', { status: 401 }));
      const gateway = new AiGateway({
        env: {
          AI_PROVIDER: 'groq',
          AI_ROUTING_MODE: 'single',
          AI_ENABLE_NVIDIA_NIM: 'false',
          AI_ENABLE_PAID_FALLBACK: 'false',
          GROQ_API_KEY: secret,
          AI_MAX_RETRIES: '2',
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
        telemetry: createTelemetrySink().sink,
      });
      let thrown: Error | undefined;
      try {
        await gateway.execute('failure.diagnose', sampleContext, { skipBudget: true });
      } catch (error) {
        thrown = error as Error;
      }
      expect(thrown).toBeDefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(thrown?.message)).not.toContain(secret);
    });

    it('retries transient 429/503 within bounds and fails over with complete telemetry', async () => {
      const nimModel = 'nvidia/nemotron-3-super-120b-a12b';
      for (const scenario of [
        { status: 429, headers: { 'Retry-After': '0' } as Record<string, string>, code: 'rate_limit_429' },
        { status: 503, headers: {} as Record<string, string>, code: 'overloaded_503' },
      ]) {
        let groqCalls = 0;
        let nimCalls = 0;
        const fetchMock = vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('api.groq.com')) {
            groqCalls += 1;
            return new Response('transient failure', { status: scenario.status, headers: scenario.headers });
          }
          if (url.includes('integrate.api.nvidia.com')) {
            nimCalls += 1;
            return okCompletion(JSON.stringify(sampleDiagnosis), nimModel);
          }
          return new Response('unexpected url', { status: 500 });
        });
        const telemetry = createTelemetrySink();
        const gateway = new AiGateway({
          env: {
            AI_PROVIDER: 'groq',
            AI_ROUTING_MODE: 'failover',
            GROQ_API_KEY: 'gsk_hardening_retry_key_123456',
            NVIDIA_NIM_API_KEY: 'nvapi-hardening-retry-key-123456',
            AI_ENABLE_PAID_FALLBACK: 'false',
            AI_MAX_RETRIES: '1',
            AI_RETRY_INITIAL_DELAY_MS: '1',
            AI_RETRY_JITTER: 'false',
          },
          fetchImpl: fetchMock as unknown as typeof fetch,
          telemetry: telemetry.sink,
        });

        const result = await gateway.execute(
          'failure.diagnose',
          sampleContext,
          { skipBudget: true },
          () => sampleDiagnosis,
        );
        expect(groqCalls).toBe(2); // initial + 1 bounded retry
        expect(nimCalls).toBe(1);
        expect(result.provider).toBe('nvidia-nim');
        expect(result.failoverPath).toEqual(['groq', 'nvidia-nim']);
        expect(result.failureCodes).toContain(scenario.code);
        expect(result.fallbackReason).toContain(`groq:${scenario.code}`);
        expect(result.attemptedProviders).toEqual(expect.arrayContaining(['groq', 'nvidia-nim']));
        expect(result.attemptTraces).toHaveLength(2);
        expect(result.attemptTraces[0].outcome).toBe('failed');
        expect(result.attemptTraces[1].outcome).toBe('success');

        const record = telemetry.records[telemetry.records.length - 1];
        expect(record.status).toBe('success');
        expect(record.fallbackReason).toContain(`groq:${scenario.code}`);
        expect(record.failureCodes).toContain(scenario.code);
        expect(record.attemptedProviders).toEqual(expect.arrayContaining(['groq', 'nvidia-nim']));
        expect(record.attemptTraces).toHaveLength(2);
      }
    });

    it('aborts a hung provider at timeout and releases the bulkhead slot', async () => {
      const hangingAdapter = {
        execute: vi.fn().mockReturnValue(new Promise(() => {})),
      };
      const gateway = new AiGateway({
        env: {
          AI_PROVIDER: 'groq',
          AI_ROUTING_MODE: 'single',
          AI_ENABLE_NVIDIA_NIM: 'false',
          AI_ENABLE_PAID_FALLBACK: 'false',
          GROQ_API_KEY: 'gsk_hardening_hung_key_123456',
          AI_REQUEST_TIMEOUT_MS: '30',
          AI_MAX_RETRIES: '0',
        },
        adapters: { groq: hangingAdapter as any },
        telemetry: createTelemetrySink().sink,
      });

      const started = Date.now();
      const result = await gateway.execute(
        'failure.diagnose',
        sampleContext,
        { skipBudget: true },
        () => sampleDiagnosis,
      );
      expect(Date.now() - started).toBeLessThan(2000);
      expect(result.provider).toBe('deterministic');
      expect(result.failureCodes).toContain('timeout');
      expect(result.fallbackReason).toContain('timed out');
      expect(hangingAdapter.execute).toHaveBeenCalledTimes(1);
      const groqHealth = gateway.healthSnapshot().find((entry) => entry.providerId === 'groq');
      expect(groqHealth?.active).toBe(0);

      const bulkhead = new Bulkhead('groq', 1);
      await expect(
        bulkhead.run(async () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect(bulkhead.activeCount).toBe(0);
    });
  });

  describe('Circuit breaker admission & half-open probes', () => {
    it('opens after consecutive failures, short-circuits without fetch, probes once, and closes on success', async () => {
      let currentTime = 1_000;
      let fetchCalls = 0;
      const fetchMock = vi.fn().mockImplementation(async () => {
        fetchCalls += 1;
        if (fetchCalls <= 3) {
          return new Response('service unavailable', { status: 503 });
        }
        return okCompletion(JSON.stringify(sampleDiagnosis), 'openai/gpt-oss-120b');
      });
      const telemetry = createTelemetrySink();
      const gateway = new AiGateway({
        env: {
          AI_PROVIDER: 'groq',
          AI_ROUTING_MODE: 'single',
          AI_ENABLE_NVIDIA_NIM: 'false',
          AI_ENABLE_PAID_FALLBACK: 'false',
          GROQ_API_KEY: 'gsk_hardening_breaker_key_123456',
          AI_MAX_RETRIES: '0',
          AI_RETRY_INITIAL_DELAY_MS: '1',
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
        telemetry: telemetry.sink,
        now: () => currentTime,
      });

      for (let attempt = 0; attempt < 3; attempt++) {
        const result = await gateway.execute(
          'failure.diagnose',
          sampleContext,
          { skipBudget: true },
          () => sampleDiagnosis,
        );
        expect(result.provider).toBe('deterministic');
        expect(result.failureCodes).toContain('overloaded_503');
      }
      expect(fetchCalls).toBe(3);
      expect(gateway.healthSnapshot().find((h) => h.providerId === 'groq')?.circuit.state).toBe('open');

      const shortCircuited = await gateway.execute(
        'failure.diagnose',
        sampleContext,
        { skipBudget: true },
        () => sampleDiagnosis,
      );
      expect(fetchCalls).toBe(3);
      expect(shortCircuited.provider).toBe('deterministic');
      expect(shortCircuited.failureCodes).toContain('circuit_open');
      expect(shortCircuited.fallbackReason).toContain('circuit_open');

      // Advance beyond the 30s cooldown: one half-open probe succeeds and closes the breaker.
      currentTime += 30_001;
      const recovered = await gateway.execute(
        'failure.diagnose',
        sampleContext,
        { skipBudget: true },
        () => sampleDiagnosis,
      );
      expect(fetchCalls).toBe(4);
      expect(recovered.provider).toBe('groq');
      expect(recovered.value.error_category).toBe('test_assertion');
      expect(gateway.healthSnapshot().find((h) => h.providerId === 'groq')?.circuit.state).toBe('closed');
    });

    it('allows only a bounded number of concurrent half-open probes', () => {
      let currentTime = 0;
      const breaker = new CircuitBreaker('groq', {
        failureThreshold: 2,
        openMs: 1000,
        now: () => currentTime,
      });
      expect(breaker.tryAcquire()).toBe(true);
      breaker.onFailure();
      breaker.onFailure();
      expect(breaker.snapshot().state).toBe('open');
      expect(breaker.tryAcquire()).toBe(false);

      currentTime = 1000;
      expect(breaker.tryAcquire()).toBe(true);
      expect(breaker.snapshot().state).toBe('half_open');
      expect(breaker.tryAcquire()).toBe(false); // single-probe bound respected
      breaker.onSuccess();
      expect(breaker.snapshot().state).toBe('closed');
      expect(breaker.snapshot().consecutiveFailures).toBe(0);
    });
  });

  describe('Fallback telemetry & orchestration bounds', () => {
    it('orchestrator deterministic fallback records exact reason, providers, and failure codes', async () => {
      const secret = 'gsk_orchestrator_fallback_secret_123456';
      const telemetry = createTelemetrySink();
      const failingAdapter = {
        execute: vi.fn().mockRejectedValue(
          new ProviderError({
            message: `groq overloaded Bearer ${secret}`,
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            errorClass: 'overloaded',
            status: 503,
          }),
        ),
      };
      const gateway = new AiGateway({
        env: {
          AI_PROVIDER: 'groq',
          AI_ROUTING_MODE: 'single',
          AI_ENABLE_NVIDIA_NIM: 'false',
          AI_ENABLE_PAID_FALLBACK: 'false',
          GROQ_API_KEY: secret,
          AI_MAX_RETRIES: '0',
        },
        adapters: { groq: failingAdapter as any },
        telemetry: telemetry.sink,
      });

      const orchestrator = new AgentOrchestrator(gateway);
      const output = await orchestrator.runDiagnosticWorkflow(sampleContext);

      expect(output.telemetry?.provider).toBe('deterministic');
      expect(output.telemetry?.isFallback).toBe(true);
      expect(output.telemetry?.fallbackReason).toContain('groq');
      expect(output.telemetry?.fallbackReason).toContain('overloaded_503');
      expect(output.telemetry?.attemptedProviders).toContain('groq');
      expect(output.telemetry?.failureCodes).toContain('overloaded_503');
      expect(JSON.stringify(output)).not.toContain(secret);

      const record = telemetry.records[telemetry.records.length - 1];
      expect(record.status).toBe('exhausted');
      expect(record.providerId).toBe('deterministic');
      expect(record.fallbackReason).toContain('groq');
      expect(record.failureCodes).toContain('overloaded_503');
      expect(record.attemptedProviders).toContain('groq');
      expect(record.attemptTraces?.length).toBeGreaterThanOrEqual(1);
    });

    it('orchestrator terminates cleanly at tool/iteration/model bounds without calling the model', async () => {
      const adapter = {
        execute: vi.fn().mockResolvedValue({
          content: JSON.stringify(sampleDiagnosis),
          model: 'openai/gpt-120b-instruct',
          usage: { promptTokens: 10, completionTokens: 10, estimated: false },
          latencyMs: 5,
        }),
      };
      const gateway = new AiGateway({
        env: {
          AI_PROVIDER: 'groq',
          AI_ROUTING_MODE: 'single',
          AI_ENABLE_NVIDIA_NIM: 'false',
          AI_ENABLE_PAID_FALLBACK: 'false',
          GROQ_API_KEY: 'gsk_hardening_bounds_key_123456',
        },
        adapters: { groq: adapter as any },
        telemetry: createTelemetrySink().sink,
      });
      const orchestrator = new AgentOrchestrator(gateway);

      const toolLimited = await orchestrator.runDiagnosticWorkflow(sampleContext, {
        bounds: { maxToolCalls: 1 },
      });
      expect(toolLimited.telemetry?.isFallback).toBe(true);
      expect(toolLimited.telemetry?.fallbackReason).toContain('Exceeded maximum tool calls');
      expect(toolLimited.telemetry?.failureCodes).toContain('orchestration_degraded');
      expect(toolLimited.telemetry?.attemptedProviders).toEqual([]);

      const modelLimited = await orchestrator.runDiagnosticWorkflow(sampleContext, {
        bounds: { maxModelCalls: 0 },
      });
      expect(modelLimited.telemetry?.isFallback).toBe(true);
      expect(modelLimited.telemetry?.fallbackReason).toContain('Exceeded maximum model calls');
      expect(adapter.execute).not.toHaveBeenCalled();
    });

    it('tool registry sanitizes tool execution errors without leaking secrets', async () => {
      const registry = new ToolRegistry();
      registry.register({
        name: 'exploding_tool',
        description: 'always fails for testing',
        inputSchema: z.object({}),
        outputSchema: z.object({}),
        execute: async () => {
          throw new Error('boom Bearer gsk_tool_secret_1234567890');
        },
      });
      const result = await registry.executeTool('exploding_tool', '{}');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Tool execution failed');
      expect(result.error).not.toContain('gsk_tool_secret_1234567890');
      expect(result.error).not.toContain('Bearer gsk_');
    });
  });
});
