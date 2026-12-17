/**
 * Structured LLM Diagnostic Engine (Phase 16).
 *
 * Enforces strict, evidence-grounded JSON schema for CI/CD failure diagnosis:
 * 1. Error Category (10-category taxonomy + backward-compatible aliases)
 * 2. Summary
 * 3. Root-Cause Clues
 * 4. Confirmed Observations
 * 5. Alternative Hypotheses
 * 6. Confidence Assessment
 * 7. Likely Flaky Test
 * 8. Relevant Log Lines (with real line numbers & explanations)
 * 9. Suggested Next Check
 * 10. Verification Steps
 * 11. Local Repro Command
 * 12. Uncertainty Warnings
 * 13. Telemetry (latency, token usage, cost, provider tracking)
 */

import { z } from 'zod';
import { buildDiagnosisUserPrompt as buildUserPrompt } from './diagnosis/prompt-builder.js';
import { synthesizeDiagnosisInternal, type RetryPolicyConfig } from './diagnosis/provider-runner.js';
export { callAnthropicLlm, callOpenAiLlm, isPermanentHttpError, parseRetryAfterHeader } from './diagnosis/provider-runner.js';
export { extractAndParseJson, parseAndGroundDiagnosis } from './diagnosis/grounding-validator.js';
export type { RetryPolicyConfig } from './diagnosis/provider-runner.js';
export { synthesizeDeterministicDiagnosis } from './diagnosis/deterministic-fallback.js';
import { verifyDiagnosisGrounding } from './diagnosis/grounding-validator.js';
export { verifyDiagnosisGrounding } from './diagnosis/grounding-validator.js';

export const ErrorCategorySchema = z.enum([
  'build_compile',
  'test_assertion',
  'dependency_resolution',
  'env_config',
  'container_docker',
  'database_connectivity',
  'network_infra',
  'resource_exhaustion',
  'auth_permission',
  'flaky_test',
  'unknown',
  'insufficient_evidence',
  // Backwards compatibility aliases
  'timeout',
  'infra_oom',
  'network',
]);

export type ErrorCategory = z.infer<typeof ErrorCategorySchema>;

export const ConfidenceAssessmentSchema = z.object({
  level: z.enum(['high', 'medium', 'low']),
  score: z.number().min(0).max(100),
  reasoning: z.string(),
});

export const DiagnosisTelemetrySchema = z.object({
  provider: z.enum(['groq', 'nvidia-nim', 'anthropic', 'openai', 'deterministic']),
  model: z.string(),
  latencyMs: z.number(),
  promptTokens: z.number(),
  completionTokens: z.number(),
  costUsd: z.number(),
  isFallback: z.boolean(),
  fallbackReason: z.string().optional(),
  attemptedProviders: z.array(z.string()).optional(),
  failureCodes: z.array(z.string()).optional(),
});

export type DiagnosisTelemetry = z.infer<typeof DiagnosisTelemetrySchema>;

export const DiagnosisOutputSchema = z.object({
  error_category: ErrorCategorySchema,
  summary: z.string().optional().default(''),
  root_cause_clues: z
    .string()
    .describe('1-2 concise sentences explaining the technical root cause and why it happened.'),
  confirmed_observations: z
    .array(z.string())
    .optional()
    .default([])
    .describe('Verifiable factual statements directly extracted from the log output.'),
  alternative_hypotheses: z
    .array(z.string())
    .optional()
    .default([])
    .describe('Plausible alternative explanations if the primary hypothesis is incorrect.'),
  confidence: ConfidenceAssessmentSchema.optional().default({
    level: 'medium',
    score: 60,
    reasoning: 'Heuristic assessment based on available log evidence.',
  }),
  likely_flaky_test: z.object({
    test_name: z.string().nullable().describe('Exact test name or file path if a test failed, else null.'),
    is_likely_flaky: z.boolean(),
    reasoning: z.string().describe('Why this failure looks deterministic vs intermittent/flaky.'),
  }),
  relevant_log_lines: z
    .array(
      z.object({
        line_number: z.number().int().positive(),
        content: z.string().min(1),
        explanation: z.string().describe('Short 5-8 word note on why this line matters'),
      })
    )
    .min(3)
    .max(15)
    .describe('The 3-15 highest-signal log lines that prove the root cause.'),
  suggested_next_check: z
    .string()
    .describe('Concrete, actionable next step for the developer to fix or verify the failure.'),
  verification_steps: z
    .array(z.string())
    .optional()
    .default([])
    .describe('Step-by-step verification instructions to confirm the fix before merging.'),
  local_repro_command: z
    .string()
    .nullable()
    .describe('Exact CLI command the developer can copy-paste to reproduce locally.'),
  uncertainty_warnings: z
    .array(z.string())
    .optional()
    .default([])
    .describe('Warnings if logs are truncated, missing context, or multiple causes exist.'),
  disproving_evidence: z
    .array(z.string())
    .optional()
    .default([])
    .describe('Observations that would falsify or rule out the primary hypothesis.'),
  grounding_verified: z.boolean().optional(),
  telemetry: DiagnosisTelemetrySchema.optional(),
});

export type DiagnosisOutput = z.infer<typeof DiagnosisOutputSchema>;

export interface DiagnosisContext {
  organizationId?: string;
  workflowName: string;
  jobName: string;
  stepName: string;
  exitCode: number | null;
  commitSha: string;
  modifiedFiles: string[];
  historicalStats: {
    totalOccurrences: number;
    uniquePrsAffected: number;
    sameShaRetryPasses: number;
    computedFlakinessScore: number;
  };
  slicedLogSnippet: string;
  commitDiffSnippet?: string;
  workflowDefinition?: string | null;
  signatureHash?: string;
}

export { systemPrompt, buildDiagnosisSystemPrompt, sanitizeAndWrapCiLog, wrapUntrustedCiLog } from './diagnosis/prompt-builder.js';


export function buildDiagnosisUserPrompt(params: DiagnosisContext): string {
  return buildUserPrompt(params);
}

export async function synthesizeDiagnosis(params: DiagnosisContext, options?: { timeoutMs?: number; retryConfig?: RetryPolicyConfig }): Promise<DiagnosisOutput> {
  const result = await synthesizeDiagnosisInternal(params, options);
  return verifyDiagnosisGrounding(result, params.slicedLogSnippet);
}

