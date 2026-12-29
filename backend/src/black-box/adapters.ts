/**
 * Black Box 1.0 — Compatibility Adapters over Existing Hopper Capabilities.
 *
 * Zero duplicate engines, queues, or AI provider layers: each adapter delegates
 * directly to the authoritative existing implementation and normalizes its
 * outcome into the versioned Black Box 1.0 envelope.
 */

import { HopperEngine, type HopperEngineDependencies } from '../engine/index.js';
import type { EngineDiagnosisResult } from '../engine/types.js';
import { normalizeFailureLog } from '../lib/parser/ci-log-pipeline.js';
import { calculateFlakinessScore } from '../lib/moat/flakiness-engine.js';
import { synthesizeDiagnosis, type DiagnosisContext, type DiagnosisOutput } from '../lib/ai/diagnose.js';
import { scrubSecrets } from '../lib/parser/secret-scrubber.js';
import {
  BLACK_BOX_VERSION,
  type AdhocDiagnosisBlackBoxOutput,
  type AdhocDiagnosisBlackBoxRequest,
  type BlackBoxEvidenceRef,
  type BlackBoxResult,
  type BlackBoxStageOutcome,
  type CiEventBlackBoxOutput,
  type CiEventBlackBoxRequest,
} from './contracts.js';

export interface CiEventAdapterDeps {
  engine?: Pick<HopperEngine, 'processEvent'>;
  engineDeps?: HopperEngineDependencies;
}

export interface AdhocDiagnosisAdapterDeps {
  normalizeLog?: typeof normalizeFailureLog;
  scoreFlakiness?: typeof calculateFlakinessScore;
  diagnose?: (ctx: DiagnosisContext) => Promise<DiagnosisOutput>;
}

function isDeterministicFallback(diagnosis: DiagnosisOutput | undefined): boolean {
  if (!diagnosis) return false;
  return (
    diagnosis.telemetry?.isFallback === true ||
    diagnosis.telemetry?.provider === 'deterministic'
  );
}

function roundMs(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}

function safeText(value: string, maxLength = 500): string {
  return scrubSecrets(value).slice(0, maxLength);
}

/**
 * Adapter 1: Executes a canonical CI event through the existing HopperEngine.
 */
export async function executeCiEventAdapter(
  request: CiEventBlackBoxRequest,
  deps: CiEventAdapterDeps = {}
): Promise<BlackBoxResult<CiEventBlackBoxOutput>> {
  const startedAt = performance.now();
  const engine = deps.engine ?? new HopperEngine(deps.engineDeps);
  const stages: BlackBoxStageOutcome[] = [];
  const evidence: BlackBoxEvidenceRef[] = [];
  const warnings: string[] = [];

  const engineStart = performance.now();
  const engineResult: EngineDiagnosisResult = await engine.processEvent(request.event, {
    rawLog: request.rawLog ?? request.event.rawLog,
    modifiedFiles: request.modifiedFiles ?? request.event.modifiedFiles,
  });
  const engineDuration = roundMs(performance.now() - engineStart);

  const deliveryWarnings = (engineResult.deliveryWarnings ?? []).map((w) => safeText(w, 400));
  warnings.push(...deliveryWarnings);

  const usedFallback =
    isDeterministicFallback(engineResult.diagnosis) &&
    engineResult.diagnosis?.telemetry?.model !== 'cache:signature_moat';

  if (usedFallback) {
    const reason = engineResult.diagnosis?.telemetry?.fallbackReason
      ? safeText(engineResult.diagnosis.telemetry.fallbackReason, 300)
      : 'Diagnosis fell back to deterministic analysis';
    warnings.push(reason);
  }

  if (engineResult.signatureHash) {
    evidence.push({ kind: 'signature_hash', ref: engineResult.signatureHash });
  }
  if (engineResult.failureId) {
    evidence.push({ kind: 'failure_id', ref: engineResult.failureId });
  }
  if (engineResult.reportId) {
    evidence.push({ kind: 'report_id', ref: engineResult.reportId });
  }

  const payload: CiEventBlackBoxOutput = {
    engineStatus: engineResult.status,
    signatureHash: engineResult.signatureHash,
    flakinessScore: engineResult.flakinessScore,
    flakinessClassification: engineResult.flakinessClassification,
    failureId: engineResult.failureId,
    reportId: engineResult.reportId,
    prComment: engineResult.prComment,
    diagnosis: engineResult.diagnosis,
    deliveryWarnings,
  };

  if (engineResult.status === 'failed') {
    const safeReason = safeText(engineResult.reason || 'HopperEngine reported failure');
    stages.push({
      stage: 'engine.process_event',
      status: 'failed',
      durationMs: engineDuration,
      detail: safeReason,
    });
    return {
      schemaVersion: BLACK_BOX_VERSION,
      operation: 'ci_event',
      correlationId: request.correlationId,
      idempotencyKey: request.idempotencyKey,
      status: 'failed',
      completion: 'none',
      durationMs: roundMs(performance.now() - startedAt),
      reason: safeReason,
      evidence,
      stages,
      warnings,
      error: {
        code: 'ENGINE_FAILED',
        message: safeReason,
        retryable: true,
        stage: 'engine.process_event',
      },
      payload,
    };
  }

  if (engineResult.status === 'skipped') {
    const safeReason = engineResult.reason ? safeText(engineResult.reason) : undefined;
    stages.push({
      stage: 'engine.process_event',
      status: 'skipped',
      durationMs: engineDuration,
      detail: safeReason,
    });
    return {
      schemaVersion: BLACK_BOX_VERSION,
      operation: 'ci_event',
      correlationId: request.correlationId,
      idempotencyKey: request.idempotencyKey,
      status: 'skipped',
      completion: 'none',
      durationMs: roundMs(performance.now() - startedAt),
      reason: safeReason,
      evidence,
      stages,
      warnings,
      payload,
    };
  }

  const isPartial = usedFallback || deliveryWarnings.length > 0;
  stages.push({
    stage: 'engine.process_event',
    status: usedFallback ? 'fallback' : 'ok',
    durationMs: engineDuration,
    detail: engineResult.status,
  });

  if (deliveryWarnings.length > 0) {
    stages.push({
      stage: 'integration.publish',
      status: 'failed',
      durationMs: 0,
      detail: `${deliveryWarnings.length} delivery warning(s)`,
    });
  }

  return {
    schemaVersion: BLACK_BOX_VERSION,
    operation: 'ci_event',
    correlationId: request.correlationId,
    idempotencyKey: request.idempotencyKey,
    status: isPartial ? 'partial' : 'complete',
    completion: isPartial ? 'partial' : 'complete',
    durationMs: roundMs(performance.now() - startedAt),
    reason: engineResult.reason ? safeText(engineResult.reason) : undefined,
    evidence,
    stages,
    warnings,
    payload,
  };
}

/**
 * Adapter 2: Executes ad-hoc log diagnosis using the existing normalization,
 * flakiness heuristic, and AI diagnosis synthesis modules.
 */
export async function executeAdhocDiagnosisAdapter(
  request: AdhocDiagnosisBlackBoxRequest,
  deps: AdhocDiagnosisAdapterDeps = {}
): Promise<BlackBoxResult<AdhocDiagnosisBlackBoxOutput>> {
  const startedAt = performance.now();
  const normalize = deps.normalizeLog ?? normalizeFailureLog;
  const scoreFlakiness = deps.scoreFlakiness ?? calculateFlakinessScore;
  const runDiagnosis = deps.diagnose ?? synthesizeDiagnosis;

  const stages: BlackBoxStageOutcome[] = [];
  const evidence: BlackBoxEvidenceRef[] = [];
  const warnings: string[] = [];

  const normStart = performance.now();
  const { sliced, fingerprint: signature } = normalize(
    request.rawLog,
    request.jobName,
    request.stepName
  );
  stages.push({
    stage: 'normalization',
    status: 'ok',
    durationMs: roundMs(performance.now() - normStart),
    detail: `framework=${sliced.detectedFramework}`,
  });
  evidence.push({
    kind: 'signature_hash',
    ref: signature.signatureHash,
  });

  const flakinessStart = performance.now();
  const flakinessScore = scoreFlakiness({
    sameShaRetryPasses: 0,
    uniquePrsAffected: 1,
    totalOccurrences: 1,
    mainBranchOccurrences: 0,
    cleanedSnippet: sliced.cleanedSnippet,
  });
  stages.push({
    stage: 'flakiness',
    status: 'ok',
    durationMs: roundMs(performance.now() - flakinessStart),
    detail: `score=${flakinessScore}`,
  });

  const diagStart = performance.now();
  const diagnosis = await runDiagnosis({
    organizationId: request.organizationId,
    workflowName: request.workflowName,
    jobName: request.jobName,
    stepName: request.stepName,
    exitCode: sliced.detectedExitCode,
    commitSha: request.commitSha,
    modifiedFiles: request.modifiedFiles,
    historicalStats: {
      totalOccurrences: 1,
      uniquePrsAffected: 1,
      sameShaRetryPasses: 0,
      computedFlakinessScore: flakinessScore,
    },
    slicedLogSnippet: sliced.cleanedSnippet,
  });
  const isFallback = isDeterministicFallback(diagnosis);
  stages.push({
    stage: 'diagnosis',
    status: isFallback ? 'fallback' : 'ok',
    durationMs: roundMs(performance.now() - diagStart),
    detail: `provider=${diagnosis.telemetry?.provider || 'unknown'}`,
  });

  if (isFallback) {
    warnings.push(
      safeText(
        diagnosis.telemetry?.fallbackReason || 'Diagnosis used deterministic fallback',
        300
      )
    );
  }

  return {
    schemaVersion: BLACK_BOX_VERSION,
    operation: 'adhoc_diagnosis',
    correlationId: request.correlationId,
    idempotencyKey: request.idempotencyKey,
    status: isFallback ? 'partial' : 'complete',
    completion: isFallback ? 'partial' : 'complete',
    durationMs: roundMs(performance.now() - startedAt),
    evidence,
    stages,
    warnings,
    payload: {
      signatureHash: signature.signatureHash,
      detectedFramework: sliced.detectedFramework,
      detectedExitCode: sliced.detectedExitCode,
      flakinessScore,
      isFallback,
      source: isFallback ? 'fallback' : 'ai',
      diagnosis,
    },
  };
}
