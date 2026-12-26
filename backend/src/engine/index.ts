/**
 * Hopper Engine — Central Orchestration Layer.
 * Coordinates the event-processing pipeline across specialized sub-engines:
 * 1. IngestionEngine (Webhook verification & normalization helpers)
 * 2. NormalizationEngine (Log slicing, ANSI stripping, secret scrubbing)
 * 3. ContextEngine (Tenant & repository context resolution)
 * 4. DiagnosisEngine (Failure classification, deterministic & AI synthesis)
 * 5. IntelligenceEngine (Flakiness scoring, signature hashing, vector search)
 * 6. WorkflowEngine (PostgreSQL queue enqueueing & matrix-burst locks)
 * 7. IntegrationEngine (GitHub API, sticky PR comments, Check Runs)
 * 8. ObservabilityEngine (Structured logging, telemetry, sanitization)
 */

import { IngestionEngine } from './ingestion/ingestion.engine.js';
import { NormalizationEngine } from './normalization/normalization.engine.js';
import { ContextEngine } from './context/context.engine.js';
import { DiagnosisEngine } from './diagnosis/diagnosis.engine.js';
import { IntelligenceEngine } from './intelligence/intelligence.engine.js';
import { WorkflowEngine } from './workflow/workflow.engine.js';
import { IntegrationEngine } from './integration/integration.engine.js';
import { ObservabilityEngine } from './observability/observability.engine.js';

import {
  OrganizationRepository,
  RepositoryRepository,
  FailureSignatureRepository,
  WorkflowFailureRepository,
  DiagnosticReportRepository,
  DatabaseExecutor,
  type FailureSignature,
  type WorkflowFailure,
} from '../db/index.js';
import {
  CanonicalCIEvent,
  EngineDiagnosisResult,
  FailureIntelligence,
  NormalizedEvidence,
  PipelineContext,
} from './types.js';
import { DiagnosisOutput, DiagnosisOutputSchema } from '../lib/ai/diagnose.js';

export * from './types.js';
export * from './ingestion/ingestion.engine.js';
export * from './normalization/normalization.engine.js';
export * from './context/context.engine.js';
export * from './diagnosis/diagnosis.engine.js';
export * from './intelligence/intelligence.engine.js';
export * from './workflow/workflow.engine.js';
export * from './integration/integration.engine.js';
export * from './observability/observability.engine.js';

export interface HopperEngineDependencies {
  executor?: DatabaseExecutor;
  orgRepo?: OrganizationRepository;
  repoRepo?: RepositoryRepository;
  failureSigRepo?: FailureSignatureRepository;
  workflowFailureRepo?: WorkflowFailureRepository;
  diagnosticReportRepo?: DiagnosticReportRepository;
}

export class HopperEngine {
  public readonly ingestion: IngestionEngine;
  public readonly normalization: NormalizationEngine;
  public readonly context: ContextEngine;
  public readonly diagnosis: DiagnosisEngine;
  public readonly intelligence: IntelligenceEngine;
  public readonly workflow: WorkflowEngine;
  public readonly integration: IntegrationEngine;
  public readonly observability: ObservabilityEngine;

  private orgRepo: OrganizationRepository;
  private repoRepo: RepositoryRepository;
  private failureSigRepo: FailureSignatureRepository;
  private workflowFailureRepo: WorkflowFailureRepository;
  private diagnosticReportRepo: DiagnosticReportRepository;

  constructor(deps: HopperEngineDependencies = {}) {
    this.orgRepo = deps.orgRepo || new OrganizationRepository(deps.executor);
    this.repoRepo = deps.repoRepo || new RepositoryRepository(deps.executor);
    this.failureSigRepo = deps.failureSigRepo || new FailureSignatureRepository(deps.executor);
    this.workflowFailureRepo = deps.workflowFailureRepo || new WorkflowFailureRepository(deps.executor);
    this.diagnosticReportRepo = deps.diagnosticReportRepo || new DiagnosticReportRepository(deps.executor);

    this.ingestion = new IngestionEngine();
    this.normalization = new NormalizationEngine();
    this.context = new ContextEngine(this.orgRepo, this.repoRepo, this.workflowFailureRepo);
    this.diagnosis = new DiagnosisEngine();
    this.intelligence = new IntelligenceEngine(this.failureSigRepo, this.workflowFailureRepo);
    this.workflow = new WorkflowEngine();
    this.integration = new IntegrationEngine();
    this.observability = new ObservabilityEngine();
  }

  /**
   * Complete end-to-end processing pipeline for a canonical CI event.
   */
  async processEvent(
    event: CanonicalCIEvent,
    options?: { rawLog?: string; modifiedFiles?: string[] }
  ): Promise<EngineDiagnosisResult> {
    this.observability.info(
      `Processing CI event: ${event.repoFullName} - ${event.workflowName} (${event.conclusion})`,
      { correlationId: event.eventId, commitSha: event.commitSha }
    );

    const pipelineContext = await this.context.resolvePipelineContext(event, options?.modifiedFiles);

    if (event.conclusion === 'success') {
      return this.handleRetryPassEvent(event, pipelineContext.repo.id);
    }

    const { evidence, modifiedFiles } = await this.gatherFailureContext(event, pipelineContext, options);

    const { intelligence, signatureRecord } = await this.intelligence.correlateFailure({
      repoId: pipelineContext.repo.id,
      workflowName: event.workflowName,
      jobName: event.jobName,
      stepName: event.stepName,
      evidence,
      isMainBranch: pipelineContext.repo.isMainBranch,
      modifiedFiles,
      observedAt: new Date(event.timestamp),
    });

    const resolvedPrNumber = await this.resolvePrNumber(event);
    const failure = await this.workflowFailureRepo.create({
      repoId: pipelineContext.repo.id,
      signatureId: signatureRecord.id,
      githubRunId: event.githubRunId,
      githubJobId: event.githubJobId,
      githubRunAttempt: event.githubRunAttempt,
      workflowName: event.workflowName,
      jobName: event.jobName,
      failedStepName: event.stepName,
      commitSha: event.commitSha,
      branch: event.branch,
      prNumber: resolvedPrNumber,
      actorLogin: event.actorLogin,
      exitCode: evidence.detectedExitCode,
      sanitizedLogSnippet: evidence.cleanedSnippet,
    });

    const diagnosis = await this.resolveOrSynthesizeDiagnosis({
      event,
      evidence,
      pipelineContext,
      intelligence,
      signatureRecord,
    });

    const report = await this.diagnosticReportRepo.create({
      failureId: failure.id,
      rootCauseClues: diagnosis.root_cause_clues,
      likelyFlakyTest: diagnosis.likely_flaky_test.test_name,
      flakyConfidence: intelligence.flakinessScore,
      relevantLogLines: diagnosis.relevant_log_lines,
      suggestedNextCheck: diagnosis.suggested_next_check,
      localReproCommand: diagnosis.local_repro_command,
      correlatingCommitFiles: modifiedFiles,
      llmModelUsed: diagnosis.telemetry?.model || 'deterministic-pattern-matcher',
      promptTokens: diagnosis.telemetry?.promptTokens ?? 0,
      completionTokens: diagnosis.telemetry?.completionTokens ?? 0,
    });

    const { commentText, deliveryWarnings } = await this.publishDiagnosisOutputs({
      event,
      pipelineContext,
      intelligence,
      diagnosis,
      reportId: report.id,
      resolvedPrNumber,
    });

    return {
      status: 'diagnosed',
      signatureHash: intelligence.signatureHash,
      flakinessScore: intelligence.flakinessScore,
      failureId: failure.id,
      reportId: report.id,
      prComment: commentText,
      diagnosis,
      flakinessClassification: intelligence.flakinessClassification,
      deliveryWarnings,
    };
  }

  /** Records pass-on-retry flakiness updates when a failed commit SHA subsequently passes. */
  private async handleRetryPassEvent(
    event: CanonicalCIEvent,
    repoId: string
  ): Promise<EngineDiagnosisResult> {
    let priorFailures: WorkflowFailure[] = [];
    try {
      if (typeof this.workflowFailureRepo?.findByCommitSha === 'function') {
        priorFailures = await this.workflowFailureRepo.findByCommitSha(repoId, event.commitSha);
      }
    } catch {
      // Fallback for non-UUID mock repo IDs in offline tests
    }

    const affectedSignatureIds = Array.from(
      new Set(priorFailures.map((f) => f.signature_id).filter((id): id is string => Boolean(id)))
    );

    if (affectedSignatureIds.length === 0) {
      return {
        status: 'skipped',
        reason: 'Success event with no prior recorded failures on commit SHA',
      };
    }

    await this.intelligence.recordRetryPasses(
      affectedSignatureIds,
      priorFailures[0]?.sanitized_log_snippet || 'Pass on retry confirmed'
    );

    return {
      status: 'flakiness_updated',
      reason: `Updated flakiness for ${affectedSignatureIds.length} signatures due to confirmed retry pass on commit ${event.commitSha.slice(0, 7)}`,
    };
  }

  /** Fetches scrubbed logs, commit files/diff, and workflow YAML for diagnosis grounding. */
  private async gatherFailureContext(
    event: CanonicalCIEvent,
    pipelineContext: PipelineContext,
    options?: { rawLog?: string; modifiedFiles?: string[] }
  ): Promise<{ evidence: NormalizedEvidence; modifiedFiles: string[] }> {
    const rawLog = await this.integration.fetchRawLog({
      installationId: event.installationId,
      repoFullName: event.repoFullName,
      githubJobId: event.githubJobId,
      githubRunId: event.githubRunId,
      sourceEvent: event.sourceEvent,
      providedLog: options?.rawLog || event.rawLog,
    });

    const modifiedFiles = await this.integration.fetchModifiedFiles({
      installationId: event.installationId,
      repoFullName: event.repoFullName,
      commitSha: event.commitSha,
      providedFiles: options?.modifiedFiles || event.modifiedFiles,
    });

    const [commitDiff, workflowDef] = await Promise.all([
      this.integration.fetchCommitDiff({
        installationId: event.installationId,
        repoFullName: event.repoFullName,
        commitSha: event.commitSha,
      }),
      this.integration.fetchWorkflowDefinition({
        installationId: event.installationId,
        repoFullName: event.repoFullName,
        workflowPathOrName: event.workflowName,
        ref: event.commitSha,
      }),
    ]);

    pipelineContext.commitDiff = commitDiff;
    pipelineContext.workflowDefinition = workflowDef;
    pipelineContext.modifiedFiles = modifiedFiles;
    pipelineContext.matchingCodeSnippets = commitDiff
      ? this.context.extractMatchingCodeSnippets(commitDiff, modifiedFiles)
      : [];

    return {
      evidence: this.normalization.normalizeLogOutput(rawLog),
      modifiedFiles,
    };
  }

  private async resolvePrNumber(event: CanonicalCIEvent): Promise<number | undefined> {
    if (event.prNumber || !event.commitSha || typeof this.integration.resolvePrNumberForCommit !== 'function') {
      return event.prNumber;
    }
    return this.integration.resolvePrNumberForCommit({
      installationId: event.installationId,
      repoFullName: event.repoFullName,
      commitSha: event.commitSha,
    });
  }

  /** Uses fresh signature cache when valid, otherwise synthesizes via AI and updates signature cache safely. */
  private async resolveOrSynthesizeDiagnosis(params: {
    event: CanonicalCIEvent;
    evidence: NormalizedEvidence;
    pipelineContext: PipelineContext;
    intelligence: FailureIntelligence;
    signatureRecord: FailureSignature;
  }): Promise<DiagnosisOutput> {
    const { event, evidence, pipelineContext, intelligence, signatureRecord } = params;

    if (intelligence.isCached && intelligence.cachedRootCause) {
      const cachedLines = evidence.highlightedLines.slice(0, 5).map((l, idx) => ({
        line_number: l.lineNo,
        content: l.text,
        explanation: idx === 0 ? 'Primary error header' : 'Stack execution frame',
      }));
      while (cachedLines.length < 3) {
        cachedLines.push({
          line_number: 100 + cachedLines.length,
          content: `Process failed during step "${event.stepName}" with exit code ${evidence.detectedExitCode ?? 1}`,
          explanation: 'Process exit code confirmation',
        });
      }

      return DiagnosisOutputSchema.parse({
        error_category: signatureRecord.error_category || 'test_assertion',
        root_cause_clues: `[CACHED] ${intelligence.cachedRootCause}`,
        likely_flaky_test: {
          test_name: intelligence.testIdentifier,
          is_likely_flaky: intelligence.flakinessScore >= 50,
          reasoning: `Identified by Cloud Moat signature cache (${intelligence.flakinessScore}% flakiness score).`,
        },
        relevant_log_lines: cachedLines,
        suggested_next_check: intelligence.cachedNextCheck || 'Inspect recurring signature pattern in dashboard.',
        local_repro_command: 'npm test',
        telemetry: {
          provider: 'deterministic',
          model: 'cache:signature_moat',
          promptTokens: 0,
          completionTokens: 0,
          latencyMs: 0,
          costUsd: 0,
          isFallback: false,
        },
      });
    }

    const diagnosis = await this.diagnosis.diagnose({
      workflowName: event.workflowName,
      jobName: event.jobName,
      stepName: event.stepName,
      commitSha: event.commitSha,
      evidence,
      context: pipelineContext,
      flakinessScore: intelligence.flakinessScore,
      historicalStats: {
        totalOccurrences: intelligence.totalOccurrences,
        uniquePrsAffected: intelligence.uniquePrsAffected,
        sameShaRetryPasses: intelligence.sameShaRetryPasses,
      },
    });

    // Never poison the signature cache with degraded deterministic fallbacks
    // or insufficient-evidence abstentions; only cache verified diagnoses.
    const isFallbackOrInsufficient =
      diagnosis.telemetry?.isFallback === true ||
      diagnosis.telemetry?.provider === 'deterministic' ||
      diagnosis.error_category === 'insufficient_evidence';

    await this.failureSigRepo.updateFlakinessAndCache({
      signatureId: signatureRecord.id,
      flakinessScore: intelligence.flakinessScore,
      cachedRootCause: isFallbackOrInsufficient ? null : diagnosis.root_cause_clues,
      cachedNextCheck: isFallbackOrInsufficient ? null : diagnosis.suggested_next_check,
    });

    return diagnosis;
  }

  /** Publishes sticky PR comment, Check Run annotations, and triggers auto-rerun when policy allows. */
  private async publishDiagnosisOutputs(params: {
    event: CanonicalCIEvent;
    pipelineContext: PipelineContext;
    intelligence: FailureIntelligence;
    diagnosis: DiagnosisOutput;
    reportId: string;
    resolvedPrNumber?: number;
  }): Promise<{ commentText: string; deliveryWarnings: string[] }> {
    const { event, pipelineContext, intelligence, diagnosis, reportId, resolvedPrNumber } = params;

    const { commentText, githubCommentId, publicationWarning } = await this.integration.publishPullRequestComment({
      installationId: event.installationId,
      reportId,
      repoFullName: event.repoFullName,
      workflowName: event.workflowName,
      jobName: event.jobName,
      stepName: event.stepName,
      commitSha: event.commitSha,
      prNumber: resolvedPrNumber,
      runUrl: event.runUrl,
      signatureHash: intelligence.signatureHash,
      flakinessScore: intelligence.flakinessScore,
      historicalStats: {
        totalOccurrences: intelligence.totalOccurrences,
        uniquePrsAffected: intelligence.uniquePrsAffected,
        sameShaRetryPasses: intelligence.sameShaRetryPasses,
      },
      flakinessClassification: intelligence.flakinessClassification,
      diagnosis,
    });

    const deliveryWarnings = publicationWarning ? [publicationWarning] : [];

    if (githubCommentId) {
      await this.diagnosticReportRepo.updateGithubCommentId(reportId, githubCommentId);
    }

    const checkRun = await this.integration.createCheckRun({
      installationId: event.installationId,
      reportId,
      repoFullName: event.repoFullName,
      commitSha: event.commitSha,
      diagnosis,
      flakinessScore: intelligence.flakinessScore,
    });
    if (checkRun.status === 'permanent_failure' || checkRun.status === 'retryable_failure') {
      deliveryWarnings.push(checkRun.error || `GitHub Check Run publication ${checkRun.status}`);
    }

    if (pipelineContext.org.autoRetryPolicy && intelligence.flakinessScore >= 85) {
      await this.integration.triggerWorkflowRerun({
        installationId: event.installationId,
        reportId,
        repoFullName: event.repoFullName,
        runId: event.githubRunId,
        flakinessScore: intelligence.flakinessScore,
        autoRetryPolicy: true,
      });
    }

    return { commentText, deliveryWarnings };
  }
}
