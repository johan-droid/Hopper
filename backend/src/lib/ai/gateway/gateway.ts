import crypto from 'node:crypto';
import {
  GatewayExhaustedError,
  OverloadError,
  ProviderError,
  classifyThrownError,
  extractJson,
  sanitizeSensitiveText,
  type ChatMessage,
  type GatewayAttemptTrace,
  type GatewayContext,
  type GatewayResult,
  type ProviderChatRequest,
  type ProviderChatResponse,
  type ProviderErrorClass,
  type ProviderId,
  type TaskComplexity,
} from './contracts.js';
import {
  buildProviderChain,
  getModelsForProvider,
  readProviderConfig,
  type ModelDefinition,
} from './model-registry.js';
import { ModelRouter } from './model-router.js';
import { createGroqAdapter, type ProviderAdapter } from './providers/groq.js';
import { createNvidiaNimAdapter } from './providers/nvidia-nim.js';
import { CircuitBreaker } from './resilience/circuit-breaker.js';
import { Bulkhead } from './resilience/bulkhead.js';
import { withRetries } from './resilience/retry.js';
import { ProviderHealth } from './resilience/provider-health.js';
import { QuotaManager } from './usage/quota-manager.js';
import { PostgresTelemetrySink, toTelemetryRecord, type TelemetrySink } from './telemetry.js';
import { getTask, type TaskSpec } from './task-registry.js';
import { scrubSecrets } from '../../parser/secret-scrubber.js';

export { extractJson } from './contracts.js';

/**
 * Hopper AI Gateway — the single entry point for every model call.
 *
 * Pipeline per request:
 *   task registry → model routing → provider chain → circuit breaker →
 *   budget reservation → bulkhead → retry/timeout → Zod validation →
 *   settlement → telemetry.
 *
 * Guarantees:
 *  - app services never touch a provider SDK/fetch directly
 *  - keys stay server-side (adapters are constructed from env only)
 *  - deterministic fallback is always reachable (no key / all providers failed)
 *  - spend is fail-closed: no reservation → no call, always reconciled on failure
 */

export interface AiGatewayOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly fetchImpl?: typeof fetch;
  readonly telemetry?: TelemetrySink;
  readonly quota?: QuotaManager;
  /** Injected for tests: overrides the default adapter construction. */
  readonly adapters?: Partial<Record<ProviderId, ProviderAdapter>>;
  readonly now?: () => number;
}

export interface ExecuteOptions extends GatewayContext {
  /** Override the task's default complexity for routing. */
  readonly complexity?: TaskComplexity;
  /** Skip budget reservation (internal/deterministic paths only). */
  readonly skipBudget?: boolean;
}

type AttemptErrorClass =
  | ProviderErrorClass
  | 'budget'
  | 'validation'
  | 'circuit_open'
  | 'overload';

interface AttemptFailure {
  provider: ProviderId;
  model: string;
  errorClass: AttemptErrorClass;
  errorCode: string;
  message: string;
  status?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_OVERALL_DEADLINE_MS = 60_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_INITIAL_DELAY_MS = 250;
const DEFAULT_MAX_DELAY_MS = 4_000;
const DEFAULT_MAX_CONCURRENT = 8;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_OPEN_MS = 30_000;

const PROVIDER_ERROR_CLASSES: ReadonlySet<string> = new Set<ProviderErrorClass>([
  'rate_limit',
  'timeout',
  'server',
  'network',
  'auth',
  'invalid_request',
  'model_not_found',
  'unsupported',
  'overloaded',
  'unknown',
]);

function envInt(env: NodeJS.ProcessEnv, key: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = env[key];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(max, parsed) : fallback;
}

/** Strip secrets from messages before transit (gateway-level defense in depth). */
export function scrubMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => ({ ...m, content: scrubSecrets(sanitizeSensitiveText(m.content)) }));
}

function providerErrorCode(errorClass: ProviderErrorClass, status?: number): string {
  if (status !== undefined) return `${errorClass}_${status}`;
  return errorClass;
}

function asProviderErrorClass(errorClass: AttemptErrorClass): ProviderErrorClass | undefined {
  return PROVIDER_ERROR_CLASSES.has(errorClass) ? (errorClass as ProviderErrorClass) : undefined;
}

export class AiGateway {
  private readonly env: NodeJS.ProcessEnv;
  private readonly fetchImpl: typeof fetch;
  private readonly telemetry: TelemetrySink;
  private readonly quota: QuotaManager;
  private readonly adapters: Partial<Record<ProviderId, ProviderAdapter>>;
  private readonly now: () => number;
  private readonly breakers = new Map<ProviderId, CircuitBreaker>();
  private readonly bulkheads = new Map<ProviderId, Bulkhead>();
  private readonly health = new ProviderHealth();
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryInitialDelayMs: number;
  private readonly maxConcurrent: number;
  private readonly envSecrets: string[];

  constructor(options: AiGatewayOptions = {}) {
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.telemetry = options.telemetry ?? new PostgresTelemetrySink();
    this.quota = options.quota ?? new QuotaManager();
    this.adapters = options.adapters ?? {};
    this.now = options.now ?? Date.now;
    this.timeoutMs = envInt(this.env, 'AI_REQUEST_TIMEOUT_MS', DEFAULT_TIMEOUT_MS, 120_000);
    const rawRetries = this.env.AI_MAX_RETRIES;
    const parsedRetries = rawRetries === undefined ? NaN : Number.parseInt(rawRetries, 10);
    this.maxRetries =
      Number.isFinite(parsedRetries) && parsedRetries >= 0
        ? Math.min(5, parsedRetries)
        : DEFAULT_MAX_RETRIES;
    this.retryInitialDelayMs = envInt(this.env, 'AI_RETRY_INITIAL_DELAY_MS', DEFAULT_INITIAL_DELAY_MS, 30_000);
    this.maxConcurrent = envInt(this.env, 'AI_MAX_CONCURRENT_REQUESTS', DEFAULT_MAX_CONCURRENT, 100);
    this.envSecrets = [
      this.env.GROQ_API_KEY,
      this.env.NVIDIA_NIM_API_KEY,
      this.env.ANTHROPIC_API_KEY,
      this.env.OPENAI_API_KEY,
      this.env.AI_API_KEY,
    ].filter((value): value is string => typeof value === 'string' && value.length >= 4);
  }

  private sanitize(input: string, maxLength = 500): string {
    return sanitizeSensitiveText(input, this.envSecrets).slice(0, maxLength);
  }

  // ------------------------------------------------------------- adapters ---

  private getAdapter(provider: ProviderId): ProviderAdapter | undefined {
    if (this.adapters[provider]) return this.adapters[provider];
    const config = readProviderConfig(this.env)[provider];
    if (!config.available || !config.apiKey) return undefined;

    if (provider === 'groq') {
      this.adapters[provider] = createGroqAdapter({
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: config.apiKey,
        fetchImpl: this.fetchImpl,
      });
    } else if (provider === 'nvidia-nim') {
      this.adapters[provider] = createNvidiaNimAdapter({
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        apiKey: config.apiKey,
        fetchImpl: this.fetchImpl,
      });
    } else {
      // Paid providers: OpenAI-compatible shape is verified for openai;
      // anthropic uses its own messages API — not auto-constructed here (opt-in only).
      return undefined;
    }
    return this.adapters[provider];
  }

  private getBreaker(provider: ProviderId): CircuitBreaker {
    let breaker = this.breakers.get(provider);
    if (!breaker) {
      breaker = new CircuitBreaker(provider, {
        failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
        openMs: CIRCUIT_OPEN_MS,
        now: this.now,
      });
      this.breakers.set(provider, breaker);
    }
    return breaker;
  }

  private getBulkhead(provider: ProviderId): Bulkhead {
    let bulkhead = this.bulkheads.get(provider);
    if (!bulkhead) {
      bulkhead = new Bulkhead(provider, this.maxConcurrent);
      this.bulkheads.set(provider, bulkhead);
    }
    return bulkhead;
  }

  private mirrorCircuitState(provider: ProviderId, lastError?: string | null): void {
    if (!this.telemetry.recordCircuit) return;
    try {
      const snapshot = this.getBreaker(provider).snapshot();
      this.telemetry.recordCircuit(snapshot, {
        lastError:
          snapshot.state === 'closed'
            ? null
            : this.sanitize(lastError ?? this.health.get(provider).lastError ?? ''),
      });
    } catch {
      // Telemetry persistence is best-effort.
    }
  }

  // ------------------------------------------------------------ diagnostics -

  /** Introspection for health endpoints/tests. */
  healthSnapshot(): Array<{ providerId: string; circuit: ReturnType<CircuitBreaker['snapshot']>; active: number }> {
    return [...this.breakers.entries()].map(([providerId, breaker]) => ({
      providerId,
      circuit: breaker.snapshot(),
      active: this.bulkheads.get(providerId)?.activeCount ?? 0,
    }));
  }

  // -------------------------------------------------------------- routing ---

  /**
   * Pick the best model on `provider` for the task's role requirement.
   * Prefers production-eligible, generally-available models matching the role.
   */
  selectModel(provider: ProviderId, role: string): ModelDefinition | undefined {
    const models = getModelsForProvider(provider);
    const roleMatch = models.filter((m) => (m.roles as readonly string[]).includes(role));
    const pool = roleMatch.length > 0 ? roleMatch : models;
    const preferred =
      pool.find((m) => m.productionEligible && m.availability === 'generally_available') ??
      pool.find((m) => m.availability === 'generally_available') ??
      pool[0];
    return preferred;
  }

  private selectModelForProvider(
    provider: ProviderId,
    task: Pick<TaskSpec, 'type' | 'complexity' | 'structuredOutput'>,
    complexity: TaskComplexity,
    messages: ChatMessage[],
  ): ModelDefinition | undefined {
    const estimatedInputTokens = Math.max(
      1,
      Math.ceil(messages.reduce((sum, m) => sum + m.content.length, 0) / 4),
    );
    const router = new ModelRouter({
      env: this.env,
      healthProvider: (providerId) => ({
        circuit: this.getBreaker(providerId).snapshot(),
        health: this.health.get(providerId),
      }),
    });
    const ranked = router.rankCandidates({
      taskType: task.type,
      complexity,
      structuredOutputRequired: task.structuredOutput,
      estimatedInputTokens,
      preferredProvider: provider,
      enablePaidFallback: this.env.AI_ENABLE_PAID_FALLBACK === 'true',
    });
    return (
      ranked.find((candidate) => candidate.model.provider === provider)?.model ??
      this.selectModel(provider, complexity)
    );
  }

  // ------------------------------------------------------------- execution --

  /**
   * Execute a registered task. Never throws for provider failures — returns a
   * GatewayResult whose `value` is either the validated output or a
   * deterministic fallback produced by the caller-supplied fallback builder.
   */
  async execute<I, O>(
    taskName: string,
    input: I,
    options: ExecuteOptions = {},
    fallback?: (input: I) => O,
  ): Promise<GatewayResult<O>> {
    const task = getTask(taskName) as TaskSpec<I, O> | undefined;
    if (!task) {
      throw new Error(`Unknown AI task: ${taskName}`);
    }

    const requestId = crypto.randomUUID();
    const createdAt = this.now();
    const startedAt = Date.now();
    const overallDeadlineMs = envInt(
      this.env,
      'AI_OVERALL_DEADLINE_MS',
      DEFAULT_OVERALL_DEADLINE_MS,
      300_000,
    );
    // One overall deadline spans retries and provider failover; no cascading hangs.
    const deadlineSignal = AbortSignal.timeout(overallDeadlineMs);
    const requestSignal = options.signal
      ? AbortSignal.any([options.signal, deadlineSignal])
      : deadlineSignal;
    const requestOptions: ExecuteOptions = { ...options, signal: requestSignal };
    const messages = scrubMessages(task.buildMessages(input as never));
    const failures: AttemptFailure[] = [];
    const failoverPath: string[] = [];
    const attemptTraces: GatewayAttemptTrace[] = [];

    const chain = buildProviderChain(this.env);
    let totalAttempts = 0;

    for (const provider of chain) {
      if (requestSignal.aborted) break;

      const adapter = this.getAdapter(provider);
      if (!adapter) {
        failures.push({
          provider,
          model: '-',
          errorClass: 'auth',
          errorCode: 'no_adapter_or_key',
          message: 'no adapter/key configured',
        });
        attemptTraces.push({
          provider,
          model: '-',
          outcome: 'failed',
          errorClass: 'auth',
          errorCode: 'no_adapter_or_key',
          attempts: 0,
          latencyMs: 0,
          message: 'no adapter/key configured',
        });
        continue;
      }

      const modelDef = this.selectModelForProvider(
        provider,
        task,
        options.complexity ?? task.complexity,
        messages,
      );
      if (!modelDef) {
        failures.push({
          provider,
          model: '-',
          errorClass: 'model_not_found',
          errorCode: 'no_model_for_role',
          message: 'no model for role',
        });
        attemptTraces.push({
          provider,
          model: '-',
          outcome: 'failed',
          errorClass: 'model_not_found',
          errorCode: 'no_model_for_role',
          attempts: 0,
          latencyMs: 0,
          message: 'no model for role',
        });
        continue;
      }

      const breaker = this.getBreaker(provider);
      if (!breaker.tryAcquire()) {
        failures.push({
          provider,
          model: modelDef.modelId,
          errorClass: 'circuit_open',
          errorCode: 'circuit_open',
          message: 'circuit open',
        });
        attemptTraces.push({
          provider,
          model: modelDef.modelId,
          outcome: 'failed',
          errorClass: 'circuit_open',
          errorCode: 'circuit_open',
          attempts: 0,
          latencyMs: 0,
          message: 'circuit open',
        });
        continue;
      }

      // Budget reservation — fail closed with typed diagnostics.
      let reservationId: string | undefined;
      if (!options.skipBudget) {
        let decision: { allowed: boolean; reservationId?: string; code?: string; reason?: string };
        try {
          decision = await this.quota.reserve(provider, modelDef.modelId, {
            organizationId: options.organizationId,
            idempotencyKey: options.correlationId ? `${options.correlationId}:${provider}` : undefined,
          });
        } catch (error) {
          decision = {
            allowed: false,
            code: 'ledger_unavailable',
            reason: `ledger_unavailable: ${this.sanitize(
              error instanceof Error ? error.message : String(error),
              300,
            )}`,
          };
        }
        if (!decision.allowed) {
          breaker.releaseProbe();
          const errorCode = decision.code ?? 'budget_rejected';
          const message = decision.reason ?? 'budget rejected';
          failures.push({
            provider,
            model: modelDef.modelId,
            errorClass: 'budget',
            errorCode,
            message,
          });
          attemptTraces.push({
            provider,
            model: modelDef.modelId,
            outcome: 'failed',
            errorClass: 'budget',
            errorCode,
            attempts: 0,
            latencyMs: 0,
            message,
          });
          continue;
        }
        reservationId = decision.reservationId;
      }

      const bulkhead = this.getBulkhead(provider);
      const providerStartedAt = Date.now();
      let providerAttempts = 0;
      let reservationSettled = false;

      try {
        const result = await bulkhead.run(async () => {
          if (reservationId) {
            try {
              await this.quota.markSubmitted(reservationId);
            } catch (error) {
              console.warn(
                `[AiGateway] markSubmitted failed: ${this.sanitize(
                  error instanceof Error ? error.message : String(error),
                  200,
                )}`
              );
            }
          }
          return this.callWithRetry(adapter, task, messages, modelDef, requestOptions, provider, () => {
            providerAttempts += 1;
          });
        });
        totalAttempts += Math.max(1, providerAttempts);

        // Validate structured output. Provider transport succeeded, so account
        // for billed tokens even if the payload fails validation.
        let value: O | undefined;
        let validationDetail: string | undefined;
        if (task.structuredOutput) {
          try {
            const parsed = extractJson(result.content);
            value = task.outputSchema.parse(parsed) as O;
          } catch (error) {
            validationDetail = error instanceof Error ? error.message : String(error);
          }
        } else {
          value = result.content as unknown as O;
        }

        if (validationDetail !== undefined) {
          if (reservationId && !reservationSettled) {
            try {
              await this.quota.settle({
                reservationId,
                promptTokens: result.usage.promptTokens ?? 0,
                completionTokens: result.usage.completionTokens ?? 0,
                latencyMs: result.latencyMs,
              });
            } catch (error) {
              console.warn(
                `[AiGateway] settlement failed after invalid output: ${this.sanitize(
                  error instanceof Error ? error.message : String(error),
                  200,
                )}`
              );
            }
            reservationSettled = true;
          }
          // Provider answered but its payload was unusable — never record success.
          const message = this.sanitize(validationDetail);
          breaker.onFailure();
          this.health.recordFailure(provider, message, this.now());
          this.mirrorCircuitState(provider, message);
          failoverPath.push(provider);
          failures.push({
            provider,
            model: modelDef.modelId,
            errorClass: 'validation',
            errorCode: 'output_validation_failed',
            message,
          });
          attemptTraces.push({
            provider,
            model: result.model,
            outcome: 'failed',
            errorClass: 'validation',
            errorCode: 'output_validation_failed',
            attempts: Math.max(1, providerAttempts),
            latencyMs: result.latencyMs,
            message,
          });
          continue;
        }

        breaker.onSuccess();
        this.health.recordSuccess(provider, this.now());
        this.mirrorCircuitState(provider);
        failoverPath.push(provider);

        if (reservationId && !reservationSettled) {
          try {
            await this.quota.settle({
              reservationId,
              promptTokens: result.usage.promptTokens ?? 0,
              completionTokens: result.usage.completionTokens ?? 0,
              latencyMs: result.latencyMs,
            });
          } catch (error) {
            console.warn(
              `[AiGateway] settlement failed: ${this.sanitize(
                error instanceof Error ? error.message : String(error),
                200,
              )}`
            );
          }
          reservationSettled = true;
        }

        const failureCodes = failures.map((f) => f.errorCode);
        const attemptedProviders = [...new Set([...failures.map((f) => f.provider), provider])];
        const fallbackReason =
          failures.length > 0
            ? `Failed over after ${failures
                .map((f) => `${f.provider}:${f.errorCode}`)
                .join(', ')}; succeeded on ${provider}`
            : undefined;

        attemptTraces.push({
          provider,
          model: result.model,
          outcome: 'success',
          attempts: Math.max(1, providerAttempts),
          latencyMs: result.latencyMs,
        });

        const gatewayResult: GatewayResult<O> = {
          value: value as O,
          provider,
          model: result.model,
          usage: result.usage,
          latencyMs: Date.now() - startedAt,
          attempts: totalAttempts,
          failoverPath: [...failoverPath],
          fallbackReason,
          attemptedProviders,
          failureCodes,
          attemptTraces: [...attemptTraces],
        };

        this.telemetry.record(
          toTelemetryRecord({
            requestId,
            taskId: task.name,
            taskType: task.type,
            status: 'success',
            providerId: provider,
            model: result.model,
            latencyMs: gatewayResult.latencyMs,
            attempts: gatewayResult.attempts,
            failoverPath: gatewayResult.failoverPath,
            fallbackReason,
            attemptedProviders,
            failureCodes,
            attemptTraces: gatewayResult.attemptTraces,
            organizationId: options.organizationId,
            createdAt,
            usage: result.usage,
          }),
        );
        return gatewayResult;
      } catch (error) {
        if (error instanceof OverloadError) {
          breaker.releaseProbe();
          const message = this.sanitize(error.message);
          if (reservationId && !reservationSettled) {
            try {
              await this.quota.accountFailure(reservationId, 'overload', message);
            } catch (accountingError) {
              console.warn(
                `[AiGateway] overload accounting failed: ${this.sanitize(
                  accountingError instanceof Error ? accountingError.message : String(accountingError),
                  200,
                )}`
              );
            }
            reservationSettled = true;
          }
          failures.push({
            provider,
            model: modelDef.modelId,
            errorClass: 'overload',
            errorCode: 'bulkhead_overload',
            message,
          });
          attemptTraces.push({
            provider,
            model: modelDef.modelId,
            outcome: 'failed',
            errorClass: 'overload',
            errorCode: 'bulkhead_overload',
            attempts: providerAttempts,
            latencyMs: Date.now() - providerStartedAt,
            message,
          });
          failoverPath.push(provider);
          continue;
        }

        totalAttempts += Math.max(1, providerAttempts);
        const providerError =
          error instanceof ProviderError
            ? error
            : new ProviderError({
                message: this.sanitize(error instanceof Error ? error.message : String(error)),
                provider,
                model: modelDef.modelId,
                errorClass: classifyThrownError(error),
                secrets: this.envSecrets,
              });
        const safeMessage = this.sanitize(providerError.message);

        breaker.onFailure();
        this.health.recordFailure(provider, safeMessage, this.now());
        this.mirrorCircuitState(provider, safeMessage);
        failoverPath.push(provider);
        const errorCode = providerErrorCode(providerError.errorClass, providerError.status);
        failures.push({
          provider,
          model: modelDef.modelId,
          errorClass: providerError.errorClass,
          errorCode,
          message: safeMessage,
          status: providerError.status,
        });
        attemptTraces.push({
          provider,
          model: modelDef.modelId,
          outcome: 'failed',
          errorClass: providerError.errorClass,
          errorCode,
          status: providerError.status,
          attempts: Math.max(1, providerAttempts),
          latencyMs: Date.now() - providerStartedAt,
          message: safeMessage,
        });
        if (reservationId && !reservationSettled) {
          try {
            await this.quota.accountFailure(
              reservationId,
              providerError.errorClass,
              safeMessage,
            );
          } catch (accountingError) {
            console.warn(
              `[AiGateway] failure accounting failed: ${this.sanitize(
                accountingError instanceof Error ? accountingError.message : String(accountingError),
                200,
              )}`
            );
          }
          reservationSettled = true;
        }
        continue;
      } finally {
        // Guaranteed reconciliation: no reservation may leak on any exit path.
        if (reservationId && !reservationSettled) {
          try {
            await this.quota.accountFailure(
              reservationId,
              'unknown',
              'reservation reconciled after unexpected gateway exit',
            );
          } catch {
            // Best effort; the reaper reconciles expired reservations.
          }
          reservationSettled = true;
        }
      }
    }

    // All providers exhausted → deterministic fallback if provided.
    const causes = failures.map(
      (f) => `${f.provider}/${f.model}: [${f.errorClass}:${f.errorCode}] ${f.message}`,
    );
    const failureCodes = failures.map((f) => f.errorCode);
    const attemptedProviders = [...new Set(failures.map((f) => f.provider))];
    const fallbackReason =
      failures.length > 0
        ? `All eligible providers failed: ${causes.join(' | ')}`
        : 'No eligible AI provider configured';

    if (fallback) {
      const value = fallback(input);
      const gatewayResult: GatewayResult<O> = {
        value,
        provider: 'deterministic',
        model: 'deterministic-fallback',
        usage: { promptTokens: null, completionTokens: null, estimated: true },
        latencyMs: Date.now() - startedAt,
        attempts: totalAttempts,
        failoverPath: [...failoverPath],
        fallbackReason,
        attemptedProviders,
        failureCodes,
        attemptTraces: [...attemptTraces],
      };
      this.telemetry.record(
        toTelemetryRecord({
          requestId,
          taskId: task.name,
          taskType: task.type,
          status: 'exhausted',
          providerId: 'deterministic',
          model: 'deterministic-fallback',
          latencyMs: gatewayResult.latencyMs,
          attempts: totalAttempts,
          failoverPath: gatewayResult.failoverPath,
          fallbackReason,
          attemptedProviders,
          failureCodes,
          attemptTraces: gatewayResult.attemptTraces,
          organizationId: options.organizationId,
          createdAt,
          errorClass: asProviderErrorClass(failures[0]?.errorClass ?? 'unknown') ?? 'unknown',
        }),
      );
      return gatewayResult;
    }

    const firstFailure = failures[0];
    this.telemetry.record(
      toTelemetryRecord({
        requestId,
        taskId: task.name,
        taskType: task.type,
        status: 'exhausted',
        providerId: firstFailure?.provider ?? 'none',
        model: firstFailure?.model ?? '-',
        latencyMs: Date.now() - startedAt,
        attempts: totalAttempts,
        failoverPath: [...failoverPath],
        fallbackReason,
        attemptedProviders,
        failureCodes,
        attemptTraces: [...attemptTraces],
        organizationId: options.organizationId,
        createdAt,
        errorClass: asProviderErrorClass(firstFailure?.errorClass ?? 'unknown') ?? 'unknown',
      }),
    );
    throw new GatewayExhaustedError(causes, { failureCodes, attemptedProviders });
  }

  /**
   * Enforce a hard per-attempt deadline even if an adapter ignores AbortSignal
   * (e.g. a hung injected adapter). Always clears timers/listeners.
   */
  private executeWithTimeout(
    adapter: ProviderAdapter,
    request: ProviderChatRequest,
    provider: ProviderId,
    parentSignal?: AbortSignal,
  ): Promise<ProviderChatResponse> {
    const timeoutMs = this.timeoutMs;
    return new Promise<ProviderChatResponse>((resolve, reject) => {
      const controller = new AbortController();
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const cleanup = () => {
        if (timer !== undefined) clearTimeout(timer);
        parentSignal?.removeEventListener('abort', onParentAbort);
      };
      const finishReject = (error: unknown) => {
        if (finished) return;
        finished = true;
        cleanup();
        reject(error);
      };
      const onParentAbort = () => {
        controller.abort(parentSignal?.reason);
        const reasonName = (parentSignal?.reason as { name?: string } | undefined)?.name;
        finishReject(
          new ProviderError({
            message:
              reasonName === 'TimeoutError'
                ? `${provider}: overall deadline exceeded`
                : `${provider}: request cancelled`,
            provider,
            model: request.model,
            errorClass: 'timeout',
          })
        );
      };

      if (parentSignal?.aborted) {
        onParentAbort();
        return;
      }
      parentSignal?.addEventListener('abort', onParentAbort, { once: true });

      timer = setTimeout(() => {
        controller.abort(new Error('timeout'));
        finishReject(
          new ProviderError({
            message: `${provider}: timed out after ${timeoutMs}ms`,
            provider,
            model: request.model,
            errorClass: 'timeout',
          })
        );
      }, timeoutMs);

      try {
        adapter
          .execute({ ...request, signal: controller.signal, timeoutMs })
          .then(
            (response) => {
              if (finished) return;
              finished = true;
              cleanup();
              resolve(response);
            },
            (error) => finishReject(error)
          );
      } catch (error) {
        finishReject(error);
      }
    });
  }

  /** Retry loop for a single provider attempt (handles transient errors only). */
  private async callWithRetry<I, O>(
    adapter: ProviderAdapter,
    task: TaskSpec<I, O>,
    messages: ChatMessage[],
    modelDef: ModelDefinition,
    options: ExecuteOptions,
    provider: ProviderId,
    onAttempt: () => void,
  ) {
    const maxTokens = task.structuredOutput
      ? Math.min(modelDef.maxCompletionTokens, 4096)
      : modelDef.maxCompletionTokens;
    const request: ProviderChatRequest = {
      model: modelDef.modelId,
      messages,
      maxTokens,
      temperature: 0,
      jsonMode: task.structuredOutput && modelDef.capabilities.structuredJson === 'json_mode',
      timeoutMs: this.timeoutMs,
      signal: options.signal,
    };

    return withRetries(
      () => {
        onAttempt();
        return this.executeWithTimeout(adapter, request, provider, options.signal);
      },
      {
        maxRetries: this.maxRetries,
        initialDelayMs: this.retryInitialDelayMs,
        maxDelayMs: DEFAULT_MAX_DELAY_MS,
        jitter: this.env.AI_RETRY_JITTER === 'false' ? false : true,
        signal: options.signal,
      },
    ).catch((error) => {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError({
        message: `${provider}: ${this.sanitize(
          error instanceof Error ? error.message : String(error)
        )}`,
        provider,
        model: modelDef.modelId,
        errorClass: classifyThrownError(error),
      });
    });
  }
}

/** Process-wide gateway instance (lazy — no DB/network at import time). */
let shared: AiGateway | null = null;

export function getAiGateway(): AiGateway {
  if (!shared) shared = new AiGateway();
  return shared;
}

/** Test helper — swap the shared instance. */
export function setAiGateway(gateway: AiGateway | null): void {
  shared = gateway;
}
