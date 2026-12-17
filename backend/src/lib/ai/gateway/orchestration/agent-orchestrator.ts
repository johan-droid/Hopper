/**
 * Diagnostic Agent Orchestrator (Hopper AI Orchestration Layer).
 *
 * Implements bounded, multi-stage diagnostic agent execution:
 * Stage 1: Failure understanding & metadata intake
 * Stage 2: Evidence correlation & hypothesis generation
 * Stage 3: Historical intelligence & flakiness evaluation
 * Stage 4: Structured diagnosis synthesis
 * Stage 5: Output schema & line-number verification
 * Stage 6: Persistence preparation & reporting handoff
 *
 * Enforces hard bounds on model calls, iterations, tool execution, and token ceilings.
 * Gracefully falls back to high-precision deterministic analysis upon any boundary violation.
 */

import crypto from 'node:crypto';
import type { AiGateway } from '../gateway.js';
import {
  sanitizeSensitiveText,
  type GatewayContext,
  type GatewayResult,
} from '../contracts.js';
import {
  WorkflowState,
  type WorkflowBounds,
} from './workflow-state.js';
import { ToolRegistry } from './tool-registry.js';
import { OutputValidator } from './output-validator.js';
import {
  type DiagnosisContext,
  type DiagnosisOutput,
  DiagnosisTelemetrySchema,
  synthesizeDeterministicDiagnosis,
} from '../../diagnose.js';
import type { DiagnosisTelemetry } from '../../diagnose.js';

export interface OrchestrationOptions extends GatewayContext {
  readonly bounds?: Partial<WorkflowBounds>;
  readonly toolRegistry?: ToolRegistry;
}

function normalizeProvider(provider: string): DiagnosisTelemetry['provider'] {
  const parsed = DiagnosisTelemetrySchema.shape.provider.safeParse(provider);
  return parsed.success ? parsed.data : 'deterministic';
}

export class AgentOrchestrator {
  private readonly gateway: AiGateway;
  private readonly toolRegistry: ToolRegistry;

  constructor(gateway: AiGateway, toolRegistry = new ToolRegistry()) {
    this.gateway = gateway;
    this.toolRegistry = toolRegistry;
  }

  /**
   * Executes the bounded diagnostic workflow.
   */
  async runDiagnosticWorkflow(
    context: DiagnosisContext,
    options: OrchestrationOptions = {}
  ): Promise<DiagnosisOutput> {
    const workflowId = options.workflowId ?? crypto.randomUUID();
    const state = new WorkflowState(workflowId, options.bounds);

    // Overall workflow deadline: aborts in-flight provider + tool calls.
    const timeoutController = new AbortController();
    const timeoutHandle = setTimeout(() => {
      timeoutController.abort(
        new Error(`Workflow execution timed out after ${state.bounds.maxExecutionTimeMs}ms`)
      );
    }, Math.max(0, state.bounds.maxExecutionTimeMs));
    const workflowSignal = options.signal
      ? AbortSignal.any([options.signal, timeoutController.signal])
      : timeoutController.signal;

    let lastGatewayResult: GatewayResult<DiagnosisOutput> | undefined;

    const deterministicFallback = (
      reason: string,
      gatewayResult: GatewayResult<DiagnosisOutput> | undefined = lastGatewayResult,
      extraFailureCodes: string[] = [],
    ): DiagnosisOutput => {
      state.transitionTo('degraded');
      const safeReason = sanitizeSensitiveText(reason).slice(0, 500);
      const diag = synthesizeDeterministicDiagnosis(context, safeReason);
      const failureCodes = [
        ...(gatewayResult?.failureCodes ?? []),
        ...extraFailureCodes,
      ];
      if (!gatewayResult && failureCodes.length === 0) {
        failureCodes.push('orchestration_degraded');
      }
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
        provider: 'deterministic',
        isFallback: true,
        fallbackReason: safeReason,
        attemptedProviders: gatewayResult?.attemptedProviders ?? [],
        failureCodes,
      };
      return diag;
    };

    try {
      // ------------------------------------------------ Stage 1: Failure Understanding ---
      state.transitionTo('understanding');
      state.iteration += 1;

      // Extract verified factual observations from context
      if (context.workflowName && context.jobName) {
        state.ledger.confirmedObservations.push(
          `Failure occurred in workflow "${context.workflowName}" during job "${context.jobName}" (step "${context.stepName}", exit code ${context.exitCode}).`
        );
      }
      if (context.commitSha) {
        state.ledger.confirmedObservations.push(
          `Failing commit SHA: ${context.commitSha}.`
        );
      }

      // Check bounds
      const budgetViolation1 = state.checkBudgetExceeded();
      if (budgetViolation1) {
        return deterministicFallback(budgetViolation1);
      }
      if (workflowSignal.aborted) {
        return deterministicFallback(
          `Workflow aborted before evidence collection: ${sanitizeSensitiveText(
            workflowSignal.reason instanceof Error ? workflowSignal.reason.message : String(workflowSignal.reason ?? 'aborted')
          ).slice(0, 300)}`
        );
      }

      // ------------------------------------------------ Stage 2: Evidence Analysis ---
      state.transitionTo('evidence_analysis');
      const toolContext = {
        organizationId: options.organizationId,
        signal: workflowSignal,
        workflowData: {
          workflowName: context.workflowName,
          jobName: context.jobName,
          stepName: context.stepName,
          exitCode: context.exitCode,
          commitSha: context.commitSha,
          modifiedFiles: context.modifiedFiles,
          historicalStats: context.historicalStats,
          slicedLogSnippet: context.slicedLogSnippet,
          signatureHash: context.signatureHash,
        },
      };

      const runTool = async (
        name: string,
        args: Record<string, unknown>
      ): Promise<string | null> => {
        const violation = state.checkBudgetExceeded();
        if (violation) return violation;
        if (workflowSignal.aborted) {
          return `Workflow aborted: ${sanitizeSensitiveText(
            workflowSignal.reason instanceof Error ? workflowSignal.reason.message : String(workflowSignal.reason ?? 'aborted')
          ).slice(0, 200)}`;
        }
        const result = await this.toolRegistry.executeTool(
          name,
          JSON.stringify(args),
          toolContext
        );
        if (result.success) {
          state.recordToolCall(name, result.result);
        } else {
          state.recordToolAttempt();
          state.ledger.toolOutputs[`${name}_error`] = result.error ?? 'tool failed';
        }
        return null;
      };

      // Query sanitized log excerpt via tool registry
      const logViolation = await runTool('get_sanitized_log_excerpt', { maxLines: 50 });
      if (logViolation) return deterministicFallback(logViolation);

      // ------------------------------------------------ Stage 3: Historical Intelligence ---
      const historyViolation = await runTool('get_historical_occurrences', {});
      if (historyViolation) return deterministicFallback(historyViolation);

      const flakinessViolation = await runTool('get_flakiness_statistics', {});
      if (flakinessViolation) return deterministicFallback(flakinessViolation);

      // ------------------------------------------------ Stage 4: Diagnosis Synthesis ---
      state.transitionTo('synthesis');
      const budgetViolation2 = state.checkBudgetExceeded();
      if (budgetViolation2) {
        return deterministicFallback(budgetViolation2);
      }
      if (workflowSignal.aborted) {
        return deterministicFallback(
          `Workflow aborted before synthesis: ${sanitizeSensitiveText(
            workflowSignal.reason instanceof Error ? workflowSignal.reason.message : String(workflowSignal.reason ?? 'aborted')
          ).slice(0, 300)}`
        );
      }

      // Execute synthesis task through the central gateway
      const gatewayResult = await this.gateway.execute<DiagnosisContext, DiagnosisOutput>(
        'failure.diagnose',
        context,
        {
          organizationId: options.organizationId,
          correlationId: options.correlationId ?? workflowId,
          signal: workflowSignal,
        },
        // Fallback builder if all AI providers fail
        (input) =>
          synthesizeDeterministicDiagnosis(
            input,
            'AI Gateway exhausted all eligible providers'
          )
      );
      lastGatewayResult = gatewayResult;

      state.recordModelCall(
        gatewayResult.usage.promptTokens ?? 1500,
        gatewayResult.usage.completionTokens ?? 400
      );

      const attachTelemetry = (diag: DiagnosisOutput): DiagnosisOutput => {
        const existing = diag.telemetry;
        const isFallback =
          Boolean(gatewayResult.fallbackReason) ||
          gatewayResult.provider === 'deterministic' ||
          gatewayResult.failoverPath.length > 1 ||
          Boolean(existing?.isFallback);
        diag.telemetry = {
          provider: existing?.provider ?? normalizeProvider(gatewayResult.provider),
          model: existing?.model ?? gatewayResult.model,
          latencyMs: existing?.latencyMs ?? gatewayResult.latencyMs,
          promptTokens:
            existing?.promptTokens ?? gatewayResult.usage.promptTokens ?? 0,
          completionTokens:
            existing?.completionTokens ?? gatewayResult.usage.completionTokens ?? 0,
          costUsd: existing?.costUsd ?? 0,
          isFallback,
          fallbackReason:
            gatewayResult.fallbackReason ??
            existing?.fallbackReason ??
            undefined,
          attemptedProviders: gatewayResult.attemptedProviders ?? [],
          failureCodes: gatewayResult.failureCodes ?? [],
        };
        return diag;
      };

      // Deterministic fallback produced inside the gateway is already trusted
      // and carries exact fallback metadata — return it with telemetry intact.
      if (gatewayResult.provider === 'deterministic') {
        state.transitionTo('degraded');
        return attachTelemetry(gatewayResult.value);
      }

      // ------------------------------------------------ Stage 5: Output Verification ---
      state.transitionTo('verification');
      const validation = OutputValidator.validateDiagnosisOutput(
        gatewayResult.value,
        context.slicedLogSnippet
      );

      let repairFailureCode: string | undefined;
      let repairFailureDetail: string | undefined;
      if (
        !validation.isValid &&
        validation.requiresRepair &&
        state.modelCalls < state.bounds.maxModelCalls
      ) {
        // Bounded 1-attempt repair policy
        try {
          const violation = state.checkBudgetExceeded();
          if (!violation && !workflowSignal.aborted) {
            const repairResult = await this.gateway.execute<
              { malformed: string; expectedSchema: string },
              { repairedJson: string; notes?: string }
            >(
              'ai.repair_output',
              {
                malformed:
                  validation.rawText ?? JSON.stringify(gatewayResult.value),
                expectedSchema:
                  'DiagnosisOutputSchema: JSON object with error_category, root_cause_clues, likely_flaky_test, relevant_log_lines (3-15 entries with line_number/content/explanation), suggested_next_check, local_repro_command',
              },
              {
                organizationId: options.organizationId,
                correlationId: `${options.correlationId ?? workflowId}:repair`,
                signal: workflowSignal,
              }
            );
            state.recordModelCall(
              repairResult.usage.promptTokens ?? 500,
              repairResult.usage.completionTokens ?? 400
            );
            if (repairResult.provider !== 'deterministic') {
              const repairedValidation = OutputValidator.validateDiagnosisOutput(
                repairResult.value.repairedJson,
                context.slicedLogSnippet
              );
              if (repairedValidation.isValid && repairedValidation.validatedData) {
                state.transitionTo('reporting');
                return attachTelemetry(repairedValidation.validatedData);
              }
            } else {
              repairFailureCode = 'output_repair_failed';
              repairFailureDetail = repairResult.fallbackReason;
            }
          }
        } catch (repairError) {
          repairFailureCode = 'output_repair_failed';
          repairFailureDetail = sanitizeSensitiveText(
            repairError instanceof Error ? repairError.message : String(repairError)
          ).slice(0, 300);
        }
      }

      if (validation.isValid && validation.validatedData) {
        state.transitionTo('reporting');
        return attachTelemetry(validation.validatedData);
      }

      // If output failed verification and could not be repaired, return deterministic fallback
      const verificationErrors = validation.errors.join('; ');
      const repairSuffix = repairFailureDetail
        ? `; repair attempt failed: ${repairFailureDetail}`
        : '';
      const reason = gatewayResult.fallbackReason
        ? `${gatewayResult.fallbackReason}; AI output failed verification: ${verificationErrors}${repairSuffix}`
        : `AI output failed verification: ${verificationErrors}${repairSuffix}`;
      return deterministicFallback(reason, gatewayResult, [
        'output_verification_failed',
        ...(repairFailureCode ? [repairFailureCode] : []),
      ]);
    } catch (err) {
      const safeMessage = sanitizeSensitiveText(
        err instanceof Error ? err.message : String(err)
      ).slice(0, 500);
      return deterministicFallback(`Orchestration degraded: ${safeMessage}`);
    } finally {
      clearTimeout(timeoutHandle);
    }
  }
}
