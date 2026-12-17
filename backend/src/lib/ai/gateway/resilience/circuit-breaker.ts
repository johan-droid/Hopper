/**
 * Per-provider circuit breaker.
 *
 * States: closed (normal) → open (failing, reject fast) → half-open (bounded probe allowed).
 * In-memory state is authoritative for fast admission; persisted snapshots mirror
 * the `ai_circuit_breakers` table (migration 0014) via best-effort telemetry writes.
 */

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerOptions {
  /** Consecutive failures before opening. */
  readonly failureThreshold: number;
  /** How long to stay open before allowing a probe (ms). */
  readonly openMs: number;
  /** Successful probes in half-open before closing. */
  readonly halfOpenSuccesses?: number;
  /** Max concurrent probes allowed while half-open. */
  readonly maxHalfOpenProbes?: number;
  /** Clock injection for tests. */
  readonly now?: () => number;
}

export interface CircuitSnapshot {
  readonly providerId: string;
  readonly state: CircuitState;
  readonly consecutiveFailures: number;
  readonly openedAt: number | null;
  readonly nextProbeAt: number | null;
}

export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedAt: number | null = null;
  private halfOpenSuccesses = 0;
  private halfOpenInFlight = 0;
  private readonly now: () => number;
  private readonly maxHalfOpenProbes: number;

  constructor(
    readonly providerId: string,
    private readonly options: CircuitBreakerOptions,
  ) {
    this.now = options.now ?? Date.now;
    const configured = options.maxHalfOpenProbes ?? 1;
    this.maxHalfOpenProbes = Number.isFinite(configured) && configured >= 1 ? Math.floor(configured) : 1;
  }

  /** Returns true when a probe slot is available; does not consume a half-open probe. */
  canExecute(): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open') {
      const nextProbe = (this.openedAt ?? 0) + this.options.openMs;
      if (this.now() >= nextProbe) {
        this.state = 'half_open';
        this.halfOpenSuccesses = 0;
        this.halfOpenInFlight = 0;
        return true;
      }
      return false;
    }
    return this.halfOpenInFlight < this.maxHalfOpenProbes;
  }

  /** Returns true when a request may proceed and consumes a bounded half-open probe slot. */
  tryAcquire(): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open') {
      const nextProbe = (this.openedAt ?? 0) + this.options.openMs;
      if (this.now() >= nextProbe) {
        this.state = 'half_open';
        this.halfOpenSuccesses = 0;
        this.halfOpenInFlight = 0;
      } else {
        return false;
      }
    }
    if (this.halfOpenInFlight >= this.maxHalfOpenProbes) return false;
    this.halfOpenInFlight += 1;
    return true;
  }

  /** Release a half-open probe slot without changing state (e.g. local admission/budget rejection). */
  releaseProbe(): void {
    if (this.state === 'half_open' && this.halfOpenInFlight > 0) {
      this.halfOpenInFlight -= 1;
    }
  }

  onSuccess(): void {
    if (this.state === 'half_open') {
      this.halfOpenInFlight = Math.max(0, this.halfOpenInFlight - 1);
      this.halfOpenSuccesses += 1;
      if (this.halfOpenSuccesses >= (this.options.halfOpenSuccesses ?? 1)) {
        this.state = 'closed';
        this.consecutiveFailures = 0;
        this.openedAt = null;
        this.halfOpenSuccesses = 0;
        this.halfOpenInFlight = 0;
      }
      return;
    }
    this.consecutiveFailures = 0;
  }

  onFailure(): void {
    if (this.state === 'half_open') {
      // Probe failed — reopen immediately.
      this.halfOpenInFlight = Math.max(0, this.halfOpenInFlight - 1);
      this.state = 'open';
      this.openedAt = this.now();
      this.halfOpenSuccesses = 0;
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.options.failureThreshold) {
      this.state = 'open';
      this.openedAt = this.now();
    }
  }

  snapshot(): CircuitSnapshot {
    return {
      providerId: this.providerId,
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      openedAt: this.openedAt,
      nextProbeAt:
        this.state === 'open' && this.openedAt !== null ? this.openedAt + this.options.openMs : null,
    };
  }

  /**
   * Hydrate from a persisted DB row, tolerating invalid/stale values.
   * Unknown states collapse to closed; an open row missing opened_at is treated
   * as freshly opened to avoid an immediate probe stampede.
   */
  hydrate(row: {
    state?: unknown;
    consecutiveFailures?: unknown;
    openedAt?: unknown;
  }): void {
    const rawState = typeof row.state === 'string' ? row.state.trim() : '';
    const state: CircuitState =
      rawState === 'open' || rawState === 'half_open' || rawState === 'closed' ? rawState : 'closed';
    const rawFailures = Number(row.consecutiveFailures);
    const failures = Number.isFinite(rawFailures) && rawFailures > 0 ? Math.floor(rawFailures) : 0;
    const rawOpened = Number(row.openedAt);
    const openedAt = Number.isFinite(rawOpened) && rawOpened > 0 ? rawOpened : null;

    this.state = state;
    this.consecutiveFailures = failures;
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = 0;
    if (state === 'open') {
      this.openedAt = openedAt ?? this.now();
    } else {
      this.openedAt = state === 'closed' ? null : openedAt;
    }
  }

  /** Test/diagnostic helper to force a state. */
  forceState(state: CircuitState): void {
    this.state = state;
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = 0;
    if (state === 'open') {
      this.openedAt = this.now();
    } else if (state === 'closed') {
      this.consecutiveFailures = 0;
      this.openedAt = null;
    } else {
      this.openedAt = null;
    }
  }
}
