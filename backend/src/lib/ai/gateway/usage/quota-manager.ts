import { AiBudgetController } from '../../budget-controller.js';
import { sanitizeSensitiveText } from '../contracts.js';

/**
 * Quota manager — the gateway's sole admission/settlement boundary in front of
 * the durable AiBudgetController ledger.
 *
 * Ownership boundary:
 *  - AiBudgetController owns durable, row-locked ledger/reservation state.
 *  - QuotaManager translates gateway outcomes into ledger transitions and
 *    returns typed, fail-closed admission decisions (`budget_exceeded` vs
 *    `ledger_unavailable`, etc.). No other layer should call the budget
 *    controller directly for provider calls.
 */

export type QuotaFailureCode =
  | 'budget_exceeded'
  | 'ledger_unavailable'
  | 'pricing_missing'
  | 'budget_disabled'
  | 'idempotency_conflict'
  | 'budget_rejected';

export interface QuotaDecision {
  readonly allowed: boolean;
  readonly reservationId?: string;
  readonly code?: QuotaFailureCode;
  readonly reason?: string;
}

export interface QuotaContext {
  readonly organizationId?: string;
  readonly idempotencyKey?: string;
  readonly jobId?: string;
  readonly failureId?: string;
  readonly repoId?: string;
}

export interface QuotaSettleInput {
  readonly reservationId: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly latencyMs?: number;
}

/** Provider errors where the provider definitively did not charge. */
const CONFIRMED_ZERO_KINDS = new Set([
  'auth',
  'invalid_request',
  'not_found',
  'model_not_found',
  'permission_denied',
  'rate_limit',
  'overload',
]);

function classifyRejection(rejectionReason: string | undefined): QuotaFailureCode {
  const reason = rejectionReason ?? '';
  if (
    reason.startsWith('NOMINAL_BUDGET_CAP_EXCEEDED') ||
    reason.startsWith('EMERGENCY_HARD_CEILING_REACHED')
  ) {
    return 'budget_exceeded';
  }
  if (reason.startsWith('PRICING_CONFIG_MISSING')) return 'pricing_missing';
  if (reason.startsWith('ORGANIZATION_AI_BUDGET_DISABLED')) return 'budget_disabled';
  if (reason.startsWith('IDEMPOTENCY_')) return 'idempotency_conflict';
  return 'budget_rejected';
}

export class QuotaManager {
  constructor(private readonly budget: AiBudgetController = new AiBudgetController()) {}

  async reserve(provider: string, model: string, context: QuotaContext = {}): Promise<QuotaDecision> {
    try {
      const result = await this.budget.reserveBudget({
        organizationId: context.organizationId,
        idempotencyKey: context.idempotencyKey,
        jobId: context.jobId,
        failureId: context.failureId,
        repoId: context.repoId,
        provider,
        model,
      });
      if (!result.allowed) {
        const code = classifyRejection(result.rejectionReason);
        const detail = result.rejectionReason ?? 'BUDGET_REJECTED';
        return {
          allowed: false,
          code,
          reason: `${code}: ${detail}`,
        };
      }
      return { allowed: true, reservationId: result.reservationId };
    } catch (error) {
      // Fail closed: if the ledger is unreachable we do not spend.
      const detail = sanitizeSensitiveText(error instanceof Error ? error.message : String(error)).slice(0, 300);
      return {
        allowed: false,
        code: 'ledger_unavailable',
        reason: `ledger_unavailable: ${detail}`,
      };
    }
  }

  async markSubmitted(reservationId: string): Promise<boolean> {
    try {
      await this.budget.markSubmitted(reservationId);
      return true;
    } catch (error) {
      // Non-blocking transition, but never silently invisible.
      console.warn(
        `[QuotaManager] markSubmitted failed for ${reservationId}: ${sanitizeSensitiveText(
          error instanceof Error ? error.message : String(error),
        ).slice(0, 200)}`,
      );
      return false;
    }
  }

  async settle(input: QuotaSettleInput): Promise<number | null> {
    try {
      return await this.budget.settleReservation({
        reservationId: input.reservationId,
        promptTokens: input.promptTokens,
        completionTokens: input.completionTokens,
        latencyMs: input.latencyMs,
      });
    } catch (error) {
      console.warn(
        `[QuotaManager] settlement failed for ${input.reservationId}: ${sanitizeSensitiveText(
          error instanceof Error ? error.message : String(error),
        ).slice(0, 200)}`,
      );
      return null;
    }
  }

  /**
   * Account a failed attempt:
   *  - confirmed-zero error kinds → release reservation (no spend occurred)
   *  - anything else (timeout, 5xx, network) → move to usage-unknown (conservative)
   */
  async accountFailure(reservationId: string | undefined, kind: string, message: string): Promise<void> {
    if (!reservationId) return;
    const safeMessage = sanitizeSensitiveText(message).slice(0, 500);
    try {
      if (CONFIRMED_ZERO_KINDS.has(kind)) {
        await this.budget.markFailedZero(reservationId, safeMessage);
      } else {
        await this.budget.markUsageUnknown(reservationId, safeMessage);
      }
    } catch (error) {
      // Accounting failures must never mask the original provider error, but log them.
      console.warn(
        `[QuotaManager] failure accounting (${kind}) failed for ${reservationId}: ${sanitizeSensitiveText(
          error instanceof Error ? error.message : String(error),
        ).slice(0, 200)}`,
      );
    }
  }
}
