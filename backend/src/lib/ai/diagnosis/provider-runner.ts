import { AiBudgetController } from '../budget-controller.js';
import { buildDiagnosisSystemPrompt, buildDiagnosisUserPrompt } from './prompt-builder.js';
import { synthesizeDeterministicDiagnosis } from './deterministic-fallback.js';
import { DiagnosisOutputSchema, type DiagnosisContext, type DiagnosisOutput } from '../diagnose.js';
import { parseAndGroundDiagnosis } from './grounding-validator.js';

/**
 * Configuration options for the bounded retry and deadline policy.
 */
export interface RetryPolicyConfig {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  overallDeadlineMs?: number;
}

/**
 * Parses the standard HTTP `Retry-After` header value into milliseconds.
 * Supports both decimal integer seconds ("120") and IMF-fixdate / RFC 2822 date formats.
 */
export function parseRetryAfterHeader(headerValue: string | null | undefined): number | null {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = parseInt(trimmed, 10);
    return isNaN(seconds) || seconds < 0 ? null : seconds * 1000;
  }
  const dateMs = Date.parse(trimmed);
  if (!isNaN(dateMs)) {
    const delay = dateMs - Date.now();
    return delay > 0 ? delay : 0;
  }
  return null;
}

/**
 * Determines whether an HTTP status code represents a permanent (non-retryable) failure.
 * 400 (Bad Request), 401 (Unauthorized), 403 (Forbidden), 404 (Not Found), 422 (Unprocessable)
 * must NEVER be retried.
 */
export function isPermanentHttpError(status: number): boolean {
  return [400, 401, 403, 404, 422].includes(status);
}

async function fetchWithBoundedRetry(
  providerLabel: string,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  retryConfig?: RetryPolicyConfig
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

  let response: Response | null = null;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const remainingDeadline = overallDeadlineMs - (Date.now() - overallStartTime);
    if (remainingDeadline <= 50) {
      throw new Error(`Overall AI request deadline of ${overallDeadlineMs}ms exceeded before attempt ${attempt + 1}`);
    }

    const attemptTimeout = Math.min(remainingDeadline, 10000);
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(attemptTimeout),
      });

      if (response.ok) return response;

      if (isPermanentHttpError(response.status)) {
        const errText = await response.text();
        throw new Error(`${providerLabel} permanent authentication/client error (${response.status}): ${errText}`);
      }

      if (response.status === 429 || response.status >= 500) {
        if (attempt >= maxRetries) {
          const errText = await response.text();
          throw new Error(
            `${providerLabel} rate-limit/server error (${response.status}) persisted after ${maxRetries} retries: ${errText}`
          );
        }

        const retryAfterMs = parseRetryAfterHeader(response.headers.get('retry-after'));
        const baseDelay = initialDelayMs * Math.pow(2, attempt);
        const jitter = Math.random() * (initialDelayMs * 0.2);
        let delayMs = Math.min(
          retryAfterMs !== null && retryAfterMs > 0 ? Math.max(baseDelay + jitter, retryAfterMs) : baseDelay + jitter,
          maxDelayMs
        );

        const currentRemaining = overallDeadlineMs - (Date.now() - overallStartTime);
        if (delayMs >= currentRemaining) {
          throw new Error(
            `Overall AI request deadline of ${overallDeadlineMs}ms exceeded by backoff delay (${Math.round(delayMs)}ms)`
          );
        }

        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      const errText = await response.text();
      throw new Error(`${providerLabel} API returned unhandled status ${response.status}: ${errText}`);
    } catch (err: any) {
      lastError = err;
      if (err.message?.includes('permanent authentication/client error')) {
        throw err;
      }
      if (Date.now() - overallStartTime >= overallDeadlineMs) {
        throw new Error(`Overall AI request deadline of ${overallDeadlineMs}ms exceeded: ${err.message}`);
      }
      if (attempt >= maxRetries) break;

      const currentRemaining = overallDeadlineMs - (Date.now() - overallStartTime);
      const networkDelay = Math.min(initialDelayMs * Math.pow(2, attempt), 2000);
      if (networkDelay >= currentRemaining) throw err;
      await new Promise((r) => setTimeout(r, networkDelay));
    }
  }

  throw lastError || new Error(`${providerLabel} request failed after retries`);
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
    retryConfig
  );

  const data = (await response.json()) as any;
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
    retryConfig
  );

  const data = (await response.json()) as any;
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
    } catch (err: any) {
      console.warn(`[AI] Gateway orchestration failed: ${err.message}. Falling back to deterministic analysis.`);
      return synthesizeDeterministicDiagnosis(params, `Gateway error: ${err.message}`);
    }
  }

  // Single Provider: Anthropic
  if (configuredProvider === 'anthropic') {
    const anthropicKey = process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY;
    if (anthropicKey && !anthropicKey.includes('mock')) {
      const budgetController = new AiBudgetController();
      const model = (process.env.AI_MODEL && process.env.AI_MODEL.startsWith('claude'))
        ? process.env.AI_MODEL
        : 'claude-3-5-haiku-20241022';

      let reservation: any;
      try {
        reservation = await budgetController.reserveBudget({
          organizationId: params.organizationId,
          provider: 'anthropic',
          model,
        });
      } catch (err: any) {
        console.warn(`[AI] Budget controller pre-flight failed closed: ${err.message}`);
        return synthesizeDeterministicDiagnosis(params, `Budget controller unavailable: ${err.message}`);
      }

      if (!reservation.allowed) {
        console.warn(`[AI] Budget cap enforced: ${reservation.rejectionReason}`);
        return synthesizeDeterministicDiagnosis(params, `Monthly budget limit reached: ${reservation.rejectionReason}`);
      }

      try {
        await budgetController.markSubmitted(reservation.reservationId);
        const result = await callAnthropicLlm(params, anthropicKey, options?.timeoutMs, options?.retryConfig);

        await budgetController.settleReservation({
          reservationId: reservation.reservationId,
          promptTokens: result.telemetry?.promptTokens ?? 2000,
          completionTokens: result.telemetry?.completionTokens ?? 400,
          latencyMs: result.telemetry?.latencyMs,
        });

        return result;
      } catch (err: any) {
        const isTimeout =
          err.name === 'AbortError' ||
          (err.message && (err.message.toLowerCase().includes('deadline') || err.message.toLowerCase().includes('timeout')));

        try {
          if (isTimeout) {
            await budgetController.markUsageUnknown(reservation.reservationId, `Timeout: ${err.message}`);
          } else {
            await budgetController.markFailedZero(reservation.reservationId, err.message);
          }
        } catch {
          // Ignore secondary budget recording errors
        }

        console.warn(`[AI] Anthropic provider failed: ${err.message}. Falling back to deterministic analysis.`);
        return synthesizeDeterministicDiagnosis(params, `Anthropic provider error: ${err.message}`);
      }
    } else {
      return synthesizeDeterministicDiagnosis(
        params,
        'No valid ANTHROPIC_API_KEY configured for single provider "anthropic"'
      );
    }
  }

  // Single Provider: OpenAI
  if (configuredProvider === 'openai') {
    const openAiKey = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
    if (openAiKey && !openAiKey.includes('mock')) {
      const budgetController = new AiBudgetController();
      const model = (process.env.AI_MODEL && (process.env.AI_MODEL.startsWith('gpt') || process.env.AI_MODEL.startsWith('o1') || process.env.AI_MODEL.startsWith('text-')))
        ? process.env.AI_MODEL
        : 'gpt-4o-mini';

      let reservation: any;
      try {
        reservation = await budgetController.reserveBudget({
          organizationId: params.organizationId,
          provider: 'openai',
          model,
        });
      } catch (err: any) {
        console.warn(`[AI] Budget controller pre-flight failed closed: ${err.message}`);
        return synthesizeDeterministicDiagnosis(params, `Budget controller unavailable: ${err.message}`);
      }

      if (!reservation.allowed) {
        console.warn(`[AI] Budget cap enforced: ${reservation.rejectionReason}`);
        return synthesizeDeterministicDiagnosis(params, `Monthly budget limit reached: ${reservation.rejectionReason}`);
      }

      try {
        await budgetController.markSubmitted(reservation.reservationId);
        const result = await callOpenAiLlm(params, openAiKey, options?.timeoutMs, options?.retryConfig);

        await budgetController.settleReservation({
          reservationId: reservation.reservationId,
          promptTokens: result.telemetry?.promptTokens ?? 2000,
          completionTokens: result.telemetry?.completionTokens ?? 400,
          latencyMs: result.telemetry?.latencyMs,
        });

        return result;
      } catch (err: any) {
        const isTimeout =
          err.name === 'AbortError' ||
          (err.message && (err.message.toLowerCase().includes('deadline') || err.message.toLowerCase().includes('timeout')));

        try {
          if (isTimeout) {
            await budgetController.markUsageUnknown(reservation.reservationId, `Timeout: ${err.message}`);
          } else {
            await budgetController.markFailedZero(reservation.reservationId, err.message);
          }
        } catch {
          // Ignore secondary budget recording errors
        }

        console.warn(`[AI] OpenAI provider failed: ${err.message}. Falling back to deterministic analysis.`);
        return synthesizeDeterministicDiagnosis(params, `OpenAI provider error: ${err.message}`);
      }
    } else {
      return synthesizeDeterministicDiagnosis(
        params,
        'No valid OPENAI_API_KEY configured for single provider "openai"'
      );
    }
  }

  return synthesizeDeterministicDiagnosis(
    params,
    `Unsupported AI provider: "${configuredProvider}". Expected "groq", "nvidia-nim", "anthropic", "openai", or "mock".`
  );
}

