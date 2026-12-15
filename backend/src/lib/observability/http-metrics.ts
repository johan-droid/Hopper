/**
 * Bounded in-process HTTP request telemetry.
 *
 * Process-local only (appropriate for serverless/container instances); no
 * external paid observability dependency is introduced. Latency samples are
 * kept in a fixed-size reservoir so memory use stays constant under load.
 */

const MAX_SAMPLES = 1000;

const statusClasses: Record<string, number> = {
  '2xx': 0,
  '3xx': 0,
  '4xx': 0,
  '5xx': 0,
  other: 0,
};

let requestsTotal = 0;
let errorsTotal = 0;
let inFlight = 0;
const latencySamples: number[] = [];
let sampleCursor = 0;
let latencyMax: number | null = null;

export interface HttpMetricsSnapshot {
  scope: 'process';
  requestsTotal: number;
  errorsTotal: number;
  inFlight: number;
  byStatusClass: Record<string, number>;
  latencyMs: {
    sampleCount: number;
    p50: number | null;
    p95: number | null;
    p99: number | null;
    max: number | null;
  };
}

function statusClassOf(statusCode: number): string {
  if (statusCode >= 200 && statusCode < 300) return '2xx';
  if (statusCode >= 300 && statusCode < 400) return '3xx';
  if (statusCode >= 400 && statusCode < 500) return '4xx';
  if (statusCode >= 500 && statusCode < 600) return '5xx';
  return 'other';
}

export function incrementInFlight(delta: number): void {
  inFlight = Math.max(0, inFlight + delta);
}

export function recordHttpRequest(statusCode: number, durationMs: number): void {
  requestsTotal += 1;
  if (statusCode >= 500) errorsTotal += 1;
  const key = statusClassOf(statusCode);
  statusClasses[key] = (statusClasses[key] || 0) + 1;

  const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  if (latencySamples.length < MAX_SAMPLES) {
    latencySamples.push(safeDuration);
  } else {
    latencySamples[sampleCursor % MAX_SAMPLES] = safeDuration;
    sampleCursor = (sampleCursor + 1) % MAX_SAMPLES;
  }
  latencyMax = latencyMax === null ? safeDuration : Math.max(latencyMax, safeDuration);
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[index] * 100) / 100;
}

export function getHttpMetrics(): HttpMetricsSnapshot {
  const sorted = [...latencySamples].sort((a, b) => a - b);
  return {
    scope: 'process',
    requestsTotal,
    errorsTotal,
    inFlight,
    byStatusClass: { ...statusClasses },
    latencyMs: {
      sampleCount: sorted.length,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
      p99: percentile(sorted, 99),
      max: latencyMax === null ? null : Math.round(latencyMax * 100) / 100,
    },
  };
}

export function resetHttpMetrics(): void {
  requestsTotal = 0;
  errorsTotal = 0;
  inFlight = 0;
  latencySamples.length = 0;
  sampleCursor = 0;
  latencyMax = null;
  for (const key of Object.keys(statusClasses)) statusClasses[key] = 0;
}
