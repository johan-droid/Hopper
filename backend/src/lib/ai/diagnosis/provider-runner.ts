import { QuotaManager } from '../gateway/usage/quota-manager.js';
import {
  parseRetryAfterHeader,
  isPermanentHttpError,
  classifyThrownError,
  readBoundedResponseText,
  sanitizeSensitiveText,
  type ProviderErrorClass,
} from '../gateway/contracts.js';
import { buildDiagnosisSystemPrompt, buildDiagnosisUserPrompt } from './prompt-builder.js';
import { synthesizeDeterministicDiagnosis } from './deterministic-fallback.js';
import { type DiagnosisContext, type DiagnosisOutput } from '../diagnose.js';
import { parseAndGroundDiagnosis } from './grounding-validator.js';

export { parseRetryAfterHeader, isPermanentHttpError };

/**
 * Configuration options for the bounded retry and deadline policy.
 */
export interface RetryPolicyConfig {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  overallDeadlineMs?: number;
}

class ProviderCallError extends Error {
  constructor(
    message: string,
    readonly errorClass: ProviderErrorClass,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderCallError';
  }
}

function classifyPermanentStatus(status: number): ProviderErrorClass {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'model_not_found';
  return 'invalid_request';
}

function isTransientStatus(status: number): boolean {
  return status === 429 || status === 408 || status === 502 || status === 503 || status === 504;
}

async function readSafeBody(response: Response, secrets: readonly string[]): Promise<string> {
  try {
    const text = await readBoundedResponseText(response, 64 * 1024);
    return sanitizeSensitiveText(text, secrets).slice(0, 500);
  } catch {
    return '[unreadable response body]';
  }
}

async function fetchWithBoundedRetry(
  providerLabel: string,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  retryConfig: RetryPolicyConfig | undefined,
  secrets: readonly string[],
): Promise<Response> {
  const overallStartTime = Date.now();
  const maxRetries = retryConfig?.maxRetries ?? 2;
  const initialDelayMs =
    retryConfig?.initialDelayMs ??
    (process.env.AI_RETRY_INITIAL_DELAY_MS
      ? parseInt(process.env.AI_RETRY_INITIAL_DELAY_MS, 10)
      : process.env.NODE_ENV === 'test'
      ? 25
      : 500);
  const maxDelayMs = retryConfig?.maxDelayMs ?? 10000;
  const overallDeadlineMs = retryConfig?.overallDeadlineMs ?? timeoutMs;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const remainingDeadline = overallDeadlineMs - (Date.now() - overallStartTime);
    if (remainingDeadline <= 50) {
      throw new ProviderCallError(
        `Overall AI request deadline of ${overallDeadlineMs}ms exceeded before attempt ${attempt + 1}`,
        'timeout',
      );
    }

    const attemptTimeout = Math.min(remainingDeadline, 10000);
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(attemptTimeout),
      });

      if (response.ok) return response;

      if (isPermanentHttpError(response.status)) {
        const errText = await readSafeBody(response, secrets);
        throw new ProviderCallError(
          `${providerLabel} permanent authentication/client error (${response.status}): ${errText}`,
          classifyPermanentStatus(response.status),
          response.status,
        );
      }

      if (isTransientStatus(response.status)) {
        if (attempt >= maxRetries) {
          const errText = await readSafeBody(response, secrets);
          const errorClass: ProviderErrorClass =
            response.status === 429
              ? 'rate_limit'
              : response.status === 503
              ? 'overloaded'
              : response.status === 408
              ? 'timeout'
              : 'server';
          throw new ProviderCallError(
            `${providerLabel} rate-limit/server error (${response.status}) persisted after ${maxRetries} retries: ${errText}`,
            errorClass,
            response.status,
          );
        }

        const retryAfterMs = parseRetryAfterHeader(response.headers.get('retry-after'));
        const baseDelay = initialDelayMs * Math.pow(2, attempt);
        const jitter = Math.random() * (initialDelayMs * 0.2);
        const delayMs = Math.min(
          retryAfterMs !== null && retryAfterMs > 0
            ? Math.max(baseDelay + jitter, retryAfterMs)
            : baseDelay + jitter,
          maxDelayMs,
        );

        const currentRemaining = overallDeadlineMs - (Date.now() - overallStartTime);
        if (delayMs >= currentRemaining) {
          try {
            await response.body?.cancel();
          } catch {
            // best effort
          }
          throw new ProviderCallError(
            `Overall AI request deadline of ${overallDeadlineMs}ms exceeded by backoff delay (${Math.round(delayMs)}ms)`,
            'timeout',
          );
        }

        try {
          await response.body?.cancel();
        } catch {
          // best effort: release socket before sleeping/retrying
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      // Non-retryable status (e.g. 500 internal error) fails fast.
      const errText = await readSafeBody(response, secrets);
      throw new ProviderCallError(
        `${providerLabel} API returned unhandled status ${response.status}: ${errText}`,
        response.status >= 500 ? 'server' : 'invalid_request',
        response.status,
      );
    } catch (err: unknown) {
      if (err instanceof ProviderCallError) {
        // All ProviderCallError paths are terminal (permanent, exhausted retries, deadline).
        throw err;
      }
      const rawMessage = err instanceof Error ? err.message : String(err);
      const safeMessage = sanitizeSensitiveText(rawMessage, secrets).slice(0, 500);
      const thrownClass = classifyThrownError(err);
      const mappedClass: ProviderErrorClass =
        thrownClass === 'timeout' ? 'timeout' : thrownClass === 'network' ? 'network' : 'unknown';
      lastError = new ProviderCallError(safeMessage, mappedClass);

      if (mappedClass === 'unknown') {
        throw lastError;
      }
      if (Date.now() - overallStartTime >= overallDeadlineMs) {
        throw new ProviderCallError(
          `Overall AI request deadline of ${overallDeadlineMs}ms exceeded: ${safeMessage}`,
          'timeout',
        );
      }
      if (attempt >= maxRetries) break;

      const currentRemaining = overallDeadlineMs - (Date.now() - overallStartTime);
      const networkDelay = Math.min(initialDelayMs * Math.pow(2, attempt), 2000);
      if (networkDelay >= currentRemaining) {
        throw new ProviderCallError(
          `Overall AI request deadline of ${overallDeadlineMs}ms exceeded: ${safeMessage}`,
          'timeout',
        );
      }
      await new Promise((resolve) => setTimeout(resolve, networkDelay));
    }
  }

  throw (
    lastError ||
    new ProviderCallError(`${providerLabel} request failed after retries`, 'unknown')
  );
}

/**
 * Calls live Anthropic Claude 3.5 Haiku API with overall deadline, bounded backoff retry,
 * Retry-After header enforcement, and token telemetry.
 */
export async function callAnthropicLlm(
  params: DiagnosisContext,
  apiKey: string,
  timeoutMs = 15000,
  retryConfig?: RetryPolicyConfig
): Promise<DiagnosisOutput> {
  const model = process.env.AI_MODEL || 'claude-3-5-haiku-20241022';
  const start = performance.now();
  const response = await fetchWithBoundedRetry(
    'Anthropic',
    'https://api.anthropic.com/v1/messages',
    {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'prompt-caching-2024-07-31',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        system: [
          {
            type: 'text',
            text: buildDiagnosisSystemPrompt(),
            cache_control: { type: 'ephemeral' },
          },
        ],
        messages: [{ role: 'user', content: buildDiagnosisUserPrompt(params) }],
      }),
    },
    timeoutMs,
    retryConfig,
    [apiKey],
  );

  let data: any;
  try {
    const raw = await readBoundedResponseText(response);
    data = JSON.parse(raw);
  } catch {
    throw new ProviderCallError('Anthropic returned an invalid or oversized response body', 'unknown');
  }
  const rawText = data.content?.[0]?.text || '{}';

  const latencyMs = Math.round((performance.now() - start) * 10) / 10;
  const cacheReadTokens = data.usage?.cache_read_input_tokens ?? 0;
  const cacheCreationTokens = data.usage?.cache_creation_input_tokens ?? 0;
  const regularInputTokens = data.usage?.input_tokens ?? Math.round((params.slicedLogSnippet.length + 800) / 4);
  const promptTokens = regularInputTokens + cacheReadTokens + cacheCreationTokens;
  const completionTokens = data.usage?.output_tokens ?? Math.round(rawText.length / 4);

  const costUsd = Number(
    (
      regularInputTokens * 0.0000008 +
      cacheReadTokens * 0.00000008 +
      cacheCreationTokens * 0.000001 +
      completionTokens * 0.000004
    ).toFixed(6)
  );

  const output = parseAndGroundDiagnosis(rawText, params.slicedLogSnippet);
  output.telemetry = {
    provider: 'anthropic',
    model,
    latencyMs,
    promptTokens,
    completionTokens,
    costUsd,
    isFallback: false,
  };

  return output;
}

/**
 * Calls live OpenAI GPT-4o-mini API with overall deadline, bounded backoff retry,
 * Retry-After header enforcement, structured JSON output, and telemetry.
 */
export async function callOpenAiLlm(
  params: DiagnosisContext,
  apiKey: string,
  timeoutMs = 15000,
  retryConfig?: RetryPolicyConfig
): Promise<DiagnosisOutput> {
  const model = process.env.AI_MODEL || 'gpt-4o-mini';
  const start = performance.now();
  const response = await fetchWithBoundedRetry(
    'OpenAI',
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: buildDiagnosisSystemPrompt() },
          { role: 'user', content: buildDiagnosisUserPrompt(params) },
        ],
      }),
    },
    timeoutMs,
    retryConfig,
    [apiKey],
  );

  let data: any;
  try {
    const raw = await readBoundedResponseText(response);
    data = JSON.parse(raw);
  } catch {
    throw new ProviderCallError('OpenAI returned an invalid or oversized response body', 'unknown');
  }
  const rawText = data.choices?.[0]?.message?.content || '{}';

  const latencyMs = Math.round((performance.now() - start) * 10) / 10;
  const promptTokens = data.usage?.prompt_tokens ?? Math.round((params.slicedLogSnippet.length + 800) / 4);
  const completionTokens = data.usage?.completion_tokens ?? Math.round(rawText.length / 4);
  const costUsd = Number(((promptTokens * 0.00000015) + (completionTokens * 0.0000006)).toFixed(6));

  const output = parseAndGroundDiagnosis(rawText, params.slicedLogSnippet);
  output.telemetry = {
    provider: 'openai',
    model,
    latencyMs,
    promptTokens,
    completionTokens,
    costUsd,
    isFallback: false,
  };

  return output;
}

function classifyRunnerError(err: unknown): ProviderErrorClass {
  if (err instanceof ProviderCallError) return err.errorClass;
  const e = err as { name?: string; message?: string } | undefined;
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return 'timeout';
  const message = (e?.message ?? '').toLowerCase();
  if (message.includes('deadline') || message.includes('timeout') || message.includes('timed out')) return 'timeout';
  if (message.includes('network') || message.includes('econnreset') || message.includes('fetch failed')) return 'network';
  if (message.includes('(401)') || message.includes('(403)') || message.includes('authentication')) return 'auth';
  if (message.includes('(404)')) return 'model_not_found';
  if (message.includes('(400)') || message.includes('(422)')) return 'invalid_request';
  if (message.includes('(429)')) return 'rate_limit';
  if (message.includes('500') || message.includes('502') || message.includes('503') || message.includes('504')) return 'server';
  return 'unknown';
}

/**
 * Single-provider execution with fail-closed quota admission, guaranteed
 * reconciliation, and explicit deterministic fallback metadata.
 */
async function executeSingleProvider(
  params: DiagnosisContext,
  provider: 'anthropic' | 'openai',
  providerLabel: string,
  model: string,
  secrets: readonly string[],
  call: () => Promise<DiagnosisOutput>,
): Promise<DiagnosisOutput> {
  const quota = new QuotaManager();
  let reservationId: string | undefined;
  let reconciled = false;

  try {
    const decision = await quota.reserve(provider, model, {
      organizationId: params.organizationId,
    });
    if (!decision.allowed) {
      const code = decision.code ?? 'budget_rejected';
      const safeReason = sanitizeSensitiveText(decision.reason ?? code, secrets).slice(0, 300);
      console.warn(`[AI] Budget pre-flight rejected (${code}): ${safeReason}`);
      const fallbackReason =
        code === 'ledger_unavailable'
          ? `Budget controller unavailable: ${safeReason}`
          : code === 'budget_exceeded'
          ? `Monthly budget limit reached: ${safeReason}`
          : `AI budget rejected request: ${safeReason}`;
      const diag = synthesizeDeterministicDiagnosis(params, fallbackReason);
      diag.telemetry = {
        ...(diag.telemetry ?? {
          provider: 'deterministic',
          model: 'heuristic-rules-v3',
          latencyMs: 0,
          promptTokens: 0,
          completionTokens: 0,
          costUsd: 0,
          isFallback: true,
        }),
        isFallback: true,
        fallbackReason,
        attemptedProviders: [provider],
        failureCodes: [code],
      };
      return diag;
    }

    reservationId = decision.reservationId;
    if (reservationId) await quota.markSubmitted(reservationId);

    const result = await call();
    if (reservationId && !reconciled) {
      await quota.settle({
        reservationId,
        promptTokens: result.telemetry?.promptTokens ?? 2000,
        completionTokens: result.telemetry?.completionTokens ?? 400,
        latencyMs: result.telemetry?.latencyMs,
      });
      reconciled = true;
    }
    return result;
  } catch (err) {
    const errorClass = classifyRunnerError(err);
    const safeMessage = sanitizeSensitiveText(
      err instanceof Error ? err.message : String(err),
      secrets,
    ).slice(0, 500);

    if (reservationId && !reconciled) {
      await quota.accountFailure(reservationId, errorClass, safeMessage);
      reconciled = true;
    }

    console.warn(`[AI] ${providerLabel} provider failed: ${safeMessage}. Falling back to deterministic analysis.`);
    const fallbackReason = `${providerLabel} provider error: ${safeMessage}`;
    const diag = synthesizeDeterministicDiagnosis(params, fallbackReason);
    diag.telemetry = {
      ...(diag.telemetry ?? {
        provider: 'deterministic',
        model: 'heuristic-rules-v3',
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        costUsd: 0,
        isFallback: true,
      }),
      isFallback: true,
      fallbackReason,
      attemptedProviders: [provider],
      failureCodes: [errorClass],
    };
    return diag;
  }
}

/**
 * Intelligent diagnostic synthesizer.
 * Invokes the single explicitly configured AI provider (Anthropic or OpenAI),
 * with bounded retries, deadline enforcement, and observable fallback to
 * deterministic heuristic synthesis.
 *
 * NOTE (Architecture Mandate): Exactly ONE configured provider.
 * Secondary-provider chaining or automatic switching is strictly disallowed.
 */
export async function synthesizeDiagnosisInternal(
  params: DiagnosisContext,
  options?: { timeoutMs?: number; retryConfig?: RetryPolicyConfig }
): Promise<DiagnosisOutput> {
  const configuredProvider = (process.env.AI_PROVIDER || 'groq').toLowerCase();

  // Deterministic or mock mode bypasses external network calls entirely
  if (configuredProvider === 'mock' || configuredProvider === 'deterministic') {
    return synthesizeDeterministicDiagnosis(params);
  }

  // Multi-provider AI Gateway (Groq, NVIDIA NIM, or auto-failover gateway)
  if (
    configuredProvider === 'groq' ||
    configuredProvider === 'nvidia-nim' ||
    configuredProvider === 'gateway' ||
    configuredProvider === 'auto'
  ) {
    try {
      const { getAiGateway } = await import('../gateway/gateway.js');
      const { AgentOrchestrator } = await import('../gateway/orchestration/agent-orchestrator.js');
      const orchestrator = new AgentOrchestrator(getAiGateway());
      return await orchestrator.runDiagnosticWorkflow(params, {
        organizationId: params.organizationId,
      });
    } catch (err: unknown) {
      const secrets = [
        process.env.GROQ_API_KEY,
        process.env.NVIDIA_NIM_API_KEY,
        process.env.ANTHROPIC_API_KEY,
        process.env.OPENAI_API_KEY,
        process.env.AI_API_KEY,
      ].filter((v): v is string => Boolean(v));
      const safeMessage = sanitizeSensitiveText(
        err instanceof Error ? err.message : String(err),
        secrets,
      ).slice(0, 500);
      console.warn(`[AI] Gateway orchestration failed: ${safeMessage}. Falling back to deterministic analysis.`);
      return synthesizeDeterministicDiagnosis(params, `Gateway error: ${safeMessage}`);
    }
  }

  // Single Provider: Anthropic
  if (configuredProvider === 'anthropic') {
    const anthropicKey = process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY;
    if (
      anthropicKey &&
      !anthropicKey.includes('mock') &&
      !anthropicKey.includes('placeholder')
    ) {
      const model =
        process.env.AI_MODEL && process.env.AI_MODEL.startsWith('claude')
          ? process.env.AI_MODEL
          : 'claude-3-5-haiku-20241022';
      return executeSingleProvider(params, 'anthropic', 'Anthropic', model, [anthropicKey], () =>
        callAnthropicLlm(params, anthropicKey, options?.timeoutMs, options?.retryConfig),
      );
    }
    return synthesizeDeterministicDiagnosis(
      params,
      'No valid ANTHROPIC_API_KEY configured for single provider "anthropic"'
    );
  }

  // Single Provider: OpenAI
  if (configuredProvider === 'openai') {
    const openAiKey = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
    if (
      openAiKey &&
      !openAiKey.includes('mock') &&
      !openAiKey.includes('placeholder')
    ) {
      const model =
        process.env.AI_MODEL &&
        (process.env.AI_MODEL.startsWith('gpt') ||
          process.env.AI_MODEL.startsWith('o1') ||
          process.env.AI_MODEL.startsWith('text-'))
          ? process.env.AI_MODEL
          : 'gpt-4o-mini';
      return executeSingleProvider(params, 'openai', 'OpenAI', model, [openAiKey], () =>
        callOpenAiLlm(params, openAiKey, options?.timeoutMs, options?.retryConfig),
      );
    }
    return synthesizeDeterministicDiagnosis(
      params,
      'No valid OPENAI_API_KEY configured for single provider "openai"'
    );
  }

  return synthesizeDeterministicDiagnosis(
    params,
    `Unsupported AI provider: "${configuredProvider}". Expected "groq", "nvidia-nim", "anthropic", "openai", or "mock".`
  );
}
