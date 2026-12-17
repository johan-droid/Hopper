/**
 * AI Gateway contracts — provider-independent types, error classification,
 * and the shared chat-completion shapes every adapter normalizes to.
 *
 * Architectural invariant: application services never call Groq or NVIDIA
 * directly. They call `aiGateway.execute(task, input, context)`.
 */

export type ProviderId = 'groq' | 'nvidia-nim' | 'anthropic' | 'openai';

export const PROVIDER_IDS: readonly ProviderId[] = ['groq', 'nvidia-nim', 'anthropic', 'openai'];

/** Result-level provider identifier also covers the explicit deterministic fallback path. */
export type GatewayProviderId = ProviderId | 'deterministic';

/** Free (rate-limited / catalog) providers — eligible for automatic failover. */
export const FREE_PROVIDERS: readonly ProviderId[] = ['groq', 'nvidia-nim'];

/** Paid providers — only ever used when explicitly selected or explicitly enabled. */
export const PAID_PROVIDERS: readonly ProviderId[] = ['anthropic', 'openai'];

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatMessage {
  role: ChatRole;
  content: string;
  /** Set on tool-result messages. */
  tool_call_id?: string;
  name?: string;
}

export interface ProviderToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the tool arguments. */
  parameters: Record<string, unknown>;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  /** Raw JSON string exactly as produced by the model (untrusted). */
  arguments: string;
}

export interface TokenUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  /** true when the provider did not report usage and values are estimates. */
  estimated: boolean;
}

export interface ProviderChatRequest {
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  /** Request JSON mode only when the model's capability is verified. */
  jsonMode?: boolean;
  tools?: ProviderToolDefinition[];
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface ProviderChatResponse {
  content: string;
  toolCalls: ToolCallRequest[];
  usage: TokenUsage;
  finishReason: string | null;
  latencyMs: number;
  /** Model actually used (providers may map aliases). */
  model: string;
}

export type ProviderErrorClass =
  | 'rate_limit'
  | 'timeout'
  | 'server'
  | 'network'
  | 'auth'
  | 'invalid_request'
  | 'model_not_found'
  | 'unsupported'
  | 'overloaded'
  | 'unknown';

/**
 * Strict retry classification: only transient failures are retried.
 * `server` covers 5xx generally; only 502/503/504 are transient.
 */
export function isRetryableProviderError(error: ProviderError): boolean {
  switch (error.errorClass) {
    case 'rate_limit':
    case 'timeout':
    case 'network':
    case 'overloaded':
      return true;
    case 'server':
      return error.status === 502 || error.status === 503 || error.status === 504;
    default:
      return false;
  }
}

const SECRET_PATTERNS: RegExp[] = [
  /ghp_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /\bgsk_[A-Za-z0-9_-]{4,}\b/g,
  /\bnvapi-[A-Za-z0-9_-]{4,}\b/g,
  /\bsk-[A-Za-z0-9_-]{4,}\b/g,
  /AKIA[0-9A-Z]{16}/g,
  /Bearer\s+[^\s"',;]+/gi,
  /(?:x-api-key|api[_-]?key)["':\s=]+[^\s"',;]+/gi,
  /\bAuthorization\s*:\s*[^\s"',;]+/gi,
  /\bpostgres(?:ql)?:\/\/[^\s"']+/gi,
];

/** Strip credentials/tokens from any error or telemetry string. */
export function sanitizeSensitiveText(input: string, extraSecrets: readonly string[] = []): string {
  let output = input;
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 4) {
      output = output.split(secret).join('[REDACTED]');
    }
  }
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, (match) => {
      if (/^bearer\s+/i.test(match)) return 'Bearer [REDACTED]';
      if (/^(?:x-api-key|api[_-]?key)/i.test(match)) return '[REDACTED_HEADER]';
      if (/^authorization\s*:/i.test(match)) return 'Authorization: [REDACTED]';
      return '[REDACTED]';
    });
  }
  return output;
}

const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/**
 * Read a fetch Response body with a hard byte ceiling instead of unbounded
 * `response.json()`/`response.text()` buffering.
 */
export async function readBoundedResponseText(
  response: Response,
  maxBytes = DEFAULT_MAX_RESPONSE_BYTES,
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (text.length > maxBytes) {
      throw new Error(`Response body exceeds ${maxBytes} bytes`);
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`Response body exceeds ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

/** Extract the first JSON object/array from model output (handles code fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start === -1) throw new Error('no JSON found in output');
  const opener = candidate[start];
  const closer = opener === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === opener) depth++;
    else if (ch === closer) {
      depth--;
      if (depth === 0) return JSON.parse(candidate.slice(start, i + 1));
    }
  }
  throw new Error('unbalanced JSON in output');
}

export class ProviderError extends Error {
  readonly provider: ProviderId;
  readonly model: string;
  readonly errorClass: ProviderErrorClass;
  readonly status?: number;
  /** Parsed Retry-After delay when the provider sent one. */
  readonly retryAfterMs?: number;

  constructor(params: {
    message: string;
    provider: ProviderId;
    model: string;
    errorClass: ProviderErrorClass;
    status?: number;
    retryAfterMs?: number;
    secrets?: readonly string[];
  }) {
    super(sanitizeSensitiveText(params.message, params.secrets));
    this.name = 'ProviderError';
    this.provider = params.provider;
    this.model = params.model;
    this.errorClass = params.errorClass;
    this.status = params.status;
    this.retryAfterMs = params.retryAfterMs;
  }

  get retryable(): boolean {
    return isRetryableProviderError(this);
  }
}

/** HTTP status → permanent/transient classification. 400/401/403/404/422 are never retried. */
export function classifyHttpStatus(status: number): ProviderErrorClass {
  if (status === 429) return 'rate_limit';
  if (status === 408) return 'timeout';
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'model_not_found';
  if (status === 400 || status === 422) return 'invalid_request';
  if (status === 503) return 'overloaded';
  if (status >= 500) return 'server';
  if (status >= 400) return 'invalid_request';
  return 'unknown';
}

/** Thrown error → classification (AbortError/TimeoutError → timeout, fetch failure → network). */
export function classifyThrownError(err: unknown): ProviderErrorClass {
  const e = err as {
    name?: string;
    message?: string;
    code?: string;
    cause?: { code?: string; message?: string };
  } | undefined;
  if (!e) return 'unknown';
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return 'timeout';
  const message = (e.message || '').toLowerCase();
  const causeMessage = (e.cause?.message || '').toLowerCase();
  const codes = [e.code, e.cause?.code].filter((c): c is string => typeof c === 'string').map((c) => c.toLowerCase());
  const networkCodes = [
    'econnreset',
    'econnrefused',
    'etimedout',
    'enotfound',
    'eai_again',
    'epipe',
    'und_err_connect_timeout',
    'und_err_socket',
    'und_err_headers_timeout',
    'und_err_body_timeout',
  ];
  if (
    e.name === 'TypeError' ||
    codes.some((c) => networkCodes.includes(c)) ||
    message.includes('fetch failed') ||
    message.includes('network') ||
    message.includes('econnrefused') ||
    message.includes('enotfound') ||
    message.includes('socket hang up') ||
    message.includes('econnreset') ||
    message.includes('etimedout') ||
    causeMessage.includes('socket') ||
    causeMessage.includes('timed out')
  ) {
    return 'network';
  }
  return 'unknown';
}

/** Parses Retry-After: decimal seconds or RFC 7231 date. */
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

export function isPermanentHttpError(status: number): boolean {
  return [400, 401, 403, 404, 422].includes(status);
}

/** No configured, eligible provider could serve the task. */
export class GatewayExhaustedError extends Error {
  readonly causes: string[];
  readonly failureCodes: string[];
  readonly attemptedProviders: string[];
  constructor(
    causes: string[],
    metadata: { failureCodes?: string[]; attemptedProviders?: string[] } = {},
  ) {
    super(`AI gateway exhausted all eligible providers: ${causes.join(' | ')}`);
    this.name = 'GatewayExhaustedError';
    this.causes = causes;
    this.failureCodes = metadata.failureCodes ?? [];
    this.attemptedProviders = metadata.attemptedProviders ?? [];
  }
}

/** Provider answered but the output failed schema validation after the bounded repair attempt. */
export class OutputValidationError extends Error {
  readonly provider: ProviderId;
  readonly model: string;
  readonly detail: string;
  constructor(params: { provider: ProviderId; model: string; detail: string }) {
    super(`AI output failed validation (${params.provider}/${params.model}): ${params.detail}`);
    this.name = 'OutputValidationError';
    this.provider = params.provider;
    this.model = params.model;
    this.detail = params.detail;
  }
}

/** Bulkhead queue rejected the request instead of starving the provider. */
export class OverloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OverloadError';
  }
}

export interface GatewayAttemptTrace {
  provider: GatewayProviderId;
  model: string;
  outcome: 'success' | 'failed';
  errorClass?: ProviderErrorClass | 'budget' | 'validation' | 'circuit_open' | 'overload';
  errorCode?: string;
  status?: number;
  attempts: number;
  latencyMs: number;
  message?: string;
}

export interface GatewayResult<T> {
  value: T;
  provider: GatewayProviderId;
  model: string;
  usage: TokenUsage;
  latencyMs: number;
  attempts: number;
  failoverPath: string[];
  /** Exact reason any provider failover/deterministic fallback occurred. */
  fallbackReason?: string;
  /** Ordered providers that were attempted or failed. */
  attemptedProviders: string[];
  /** Structured failure codes observed before the final result. */
  failureCodes: string[];
  /** Per-attempt trace for failure/fallback transparency. */
  attemptTraces: GatewayAttemptTrace[];
}

export interface GatewayContext {
  organizationId?: string;
  correlationId?: string;
  workflowId?: string;
  /** Cooperative cancellation for the whole request. */
  signal?: AbortSignal;
}

// ------------------------------------------------------- task taxonomy ---

/** Complexity tier — drives model routing (light tasks go to fast models). */
export type TaskComplexity = 'light' | 'medium' | 'heavy';

/** Priority — used for ordering and bulkhead admission under load. */
export type TaskPriority = 'low' | 'medium' | 'high';

/** Canonical task types across Hopper's AI capabilities. */
export type TaskType =
  | 'failure.classify'
  | 'failure.extract_evidence'
  | 'failure.diagnose'
  | 'failure.suggest_remediation'
  | 'failure.compare_occurrences'
  | 'flakiness.explain'
  | 'log.summarize'
  | 'log.security_review'
  | 'pr.report'
  | 'ai.repair_output';
