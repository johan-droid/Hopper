/**
 * Black Box 1.0 — Versioned Internal Orchestration Contracts.
 *
 * Derived directly from Hopper's existing engine and diagnosis schemas.
 * This interface is internal-only in 1.0; it must never expose raw database
 * rows, credentials, tokens, or unrestricted provider payloads.
 */

import { z } from 'zod';
import type { CanonicalCIEvent } from '../engine/types.js';
import { type DiagnosisOutput } from '../lib/ai/diagnose.js';

export const BLACK_BOX_VERSION = '1.0' as const;

export const CanonicalCIEventSchema = z.object({
  eventId: z.string().min(1).max(255),
  source: z.enum(['github', 'gitlab', 'local', 'adhoc']),
  installationId: z.number().int(),
  orgLogin: z.string().min(1).max(255),
  accountType: z.enum(['Organization', 'User']),
  githubRepoId: z.number().int(),
  repoFullName: z.string().min(1).max(255),
  githubRunId: z.number().int(),
  githubJobId: z.number().int(),
  githubRunAttempt: z.number().int().min(1),
  workflowName: z.string().min(1).max(255),
  jobName: z.string().min(1).max(255),
  stepName: z.string().min(1).max(255),
  conclusion: z.enum(['failure', 'success']),
  commitSha: z.string().min(1).max(64),
  branch: z.string().min(1).max(255),
  prNumber: z.number().int().optional(),
  actorLogin: z.string().max(255).optional(),
  rawLog: z.string().max(1_000_000).optional(),
  modifiedFiles: z.array(z.string().max(1024)).max(200).optional(),
  runUrl: z.string().max(2048).optional(),
  sourceEvent: z.enum(['workflow_job', 'workflow_run']).optional(),
  timestamp: z.string().min(1).max(64),
}) satisfies z.ZodType<CanonicalCIEvent>;

const CommonEnvelopeSchema = {
  schemaVersion: z.literal(BLACK_BOX_VERSION),
  correlationId: z.string().min(1).max(128),
  idempotencyKey: z.string().min(1).max(255).optional(),
};

export const CiEventBlackBoxRequestSchema = z.object({
  ...CommonEnvelopeSchema,
  operation: z.literal('ci_event'),
  event: CanonicalCIEventSchema,
  rawLog: z.string().max(1_000_000).optional(),
  modifiedFiles: z.array(z.string().max(1024)).max(200).optional(),
});

export const AdhocDiagnosisBlackBoxRequestSchema = z.object({
  ...CommonEnvelopeSchema,
  operation: z.literal('adhoc_diagnosis'),
  rawLog: z.string().min(1).max(500_000),
  jobName: z.string().min(1).max(100).default('build'),
  stepName: z.string().min(1).max(100).default('test'),
  modifiedFiles: z.array(z.string().max(1024)).max(50).default([]),
  organizationId: z.string().min(1).max(128).optional(),
  workflowName: z.string().min(1).max(128).default('Adhoc Diagnostic'),
  commitSha: z.string().min(1).max(64).default('0'.repeat(40)),
});

export const BlackBoxRequestSchema = z.discriminatedUnion('operation', [
  CiEventBlackBoxRequestSchema,
  AdhocDiagnosisBlackBoxRequestSchema,
]);

export type CiEventBlackBoxRequest = z.infer<typeof CiEventBlackBoxRequestSchema>;
export type AdhocDiagnosisBlackBoxRequest = z.infer<typeof AdhocDiagnosisBlackBoxRequestSchema>;
export type BlackBoxRequest = z.input<typeof BlackBoxRequestSchema>;
export type ParsedBlackBoxRequest = z.output<typeof BlackBoxRequestSchema>;

export type BlackBoxOperation = 'ci_event' | 'adhoc_diagnosis';

export type BlackBoxStatus =
  | 'complete'
  | 'partial'
  | 'skipped'
  | 'deferred'
  | 'duplicate_ignored'
  | 'failed';

export type BlackBoxCompletion = 'complete' | 'partial' | 'none';

export type BlackBoxStageStatus = 'ok' | 'fallback' | 'skipped' | 'deferred' | 'failed';

export interface BlackBoxStageOutcome {
  stage: string;
  status: BlackBoxStageStatus;
  durationMs: number;
  detail?: string;
}

export interface BlackBoxEvidenceRef {
  kind: 'signature_hash' | 'failure_id' | 'report_id' | 'github_pr_comment' | 'log_snippet';
  ref: string;
  summary?: string;
}

export interface BlackBoxError {
  code: string;
  message: string;
  retryable: boolean;
  stage?: string;
}

export interface CiEventBlackBoxOutput {
  engineStatus: 'diagnosed' | 'flakiness_updated' | 'skipped' | 'failed';
  signatureHash?: string;
  flakinessScore?: number;
  flakinessClassification?: 'deterministic' | 'flaky' | 'infra_transient' | 'insufficient_data';
  failureId?: string;
  reportId?: string;
  prComment?: string;
  diagnosis?: DiagnosisOutput;
  deliveryWarnings: string[];
}

export interface AdhocDiagnosisBlackBoxOutput {
  signatureHash: string;
  detectedFramework: string;
  detectedExitCode: number | null;
  flakinessScore: number;
  isFallback: boolean;
  source: 'ai' | 'fallback';
  diagnosis: DiagnosisOutput;
}

export type BlackBoxPayload = CiEventBlackBoxOutput | AdhocDiagnosisBlackBoxOutput;

export interface BlackBoxResult<TPayload = BlackBoxPayload> {
  schemaVersion: typeof BLACK_BOX_VERSION;
  operation: BlackBoxOperation | 'unknown';
  correlationId: string;
  idempotencyKey?: string;
  status: BlackBoxStatus;
  completion: BlackBoxCompletion;
  durationMs: number;
  reason?: string;
  evidence: BlackBoxEvidenceRef[];
  stages: BlackBoxStageOutcome[];
  warnings: string[];
  error?: BlackBoxError;
  payload?: TPayload;
}

export interface BlackBox {
  readonly version: typeof BLACK_BOX_VERSION;
  process(request: BlackBoxRequest): Promise<BlackBoxResult>;
}
