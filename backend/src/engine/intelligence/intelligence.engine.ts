/**
 * B5. Intelligence Engine — Cloud Moat Flakiness & Failure Correlation.
 * Responsibilities:
 * - Generates normalized template and deterministic SHA-256 signature hash.
 * - Manages Cloud Moat failure signature cache (6-hour validity window).
 * - Computes additive heuristic flakiness score (2-99, not a calibrated Bayesian probability).
 * - Performs semantic vector similarity search via pgvector.
 * - Tracks cross-run occurrence counts (30d/90d, main branch vs PRs).
 */

import { computeFailureSignature } from '../../lib/parser/fingerprinter.js';
import { assessFlakinessHeuristic, calculateFlakinessScore } from '../../lib/moat/flakiness-engine.js';
import { generateEmbedding, isDeterministicFallbackEmbedding } from '../../lib/ai/embeddings.js';
import { resolveDiagnosisCache } from '../../lib/ai/diagnosis/diagnosis-cache.js';
import { FailureSignatureRepository } from '../../db/repositories/failure-signature.repository.js';
import { WorkflowFailureRepository } from '../../db/repositories/workflow-failure.repository.js';
import { NormalizedEvidence, FailureIntelligence } from '../types.js';

export class IntelligenceEngine {
  constructor(
    private failureSigRepo: FailureSignatureRepository,
    private workflowFailureRepo?: WorkflowFailureRepository
  ) {}

  /**
   * Correlates evidence against existing failure signatures and computes flakiness score.
   */
  async correlateFailure(params: {
    repoId: string;
    workflowName?: string;
    jobName: string;
    stepName: string;
    evidence: NormalizedEvidence;
    isMainBranch: boolean;
    modifiedFiles: string[];
    observedAt?: Date;
  }): Promise<{ intelligence: FailureIntelligence; signatureRecord: any }> {
    const { repoId, workflowName = '', jobName, stepName, evidence, isMainBranch, modifiedFiles } = params;
    const observationNow = params.observedAt || new Date();

    // 1. Compute Deterministic Two-Tier SHA-256 Fingerprint
    const signatureObj = computeFailureSignature(
      `${workflowName}:${jobName}`,
      stepName,
      evidence.detectedTestIdentifier,
      evidence.cleanedSnippet,
      {
        exitCode: evidence.detectedExitCode,
        category: 'test_assertion',
      }
    );

    // Compute code intersection with modified files
    const testId = (evidence.detectedTestIdentifier || '').toLowerCase();
    const hasCodeChangeIntersection = modifiedFiles.some((f) => {
      const lowerFile = f.toLowerCase();
      return (
        (testId && (testId.includes(lowerFile) || lowerFile.includes(testId))) ||
        evidence.cleanedSnippet.toLowerCase().includes(lowerFile)
      );
    });
    const branchClass: 'default_branch' | 'pr_branch' = isMainBranch ? 'default_branch' : 'pr_branch';

    // 2. Lookup existing signature in repository scope
    const existingSig = await this.failureSigRepo.findByHash(repoId, signatureObj.signatureHash);

    // Failure rows carry a timestamp per occurrence. Feed those timestamps to
    // the flakiness stage instead of treating lifetime signature counters as
    // if they were all recent.
    const recentFailures = existingSig && this.workflowFailureRepo &&
      typeof this.workflowFailureRepo.findRecentFailuresBySignatureId === 'function'
      ? await this.workflowFailureRepo.findRecentFailuresBySignatureId(
          repoId,
          existingSig.id,
          new Date(observationNow.getTime() - 30 * 24 * 60 * 60 * 1000),
          100
        )
      : [];
    const observations = recentFailures.flatMap((failure) => {
      const timestamp = new Date(failure.failed_at);
      return Number.isFinite(timestamp.getTime())
        ? [{ timestamp, status: 'fail' as const }]
        : [];
    });
    // The current webhook occurrence is timestamped by GitHub, even though its
    // workflow_failures row is persisted after intelligence correlation.
    observations.push({ timestamp: observationNow, status: 'fail' });

    let currentFlakinessScore = 0;
    let signatureRecord: any;
    // Preserve the pre-increment timestamp: incrementOccurrence resets
    // last_seen_at to NOW(), which must not make an old cached diagnosis look fresh.
    const previousSeenAt = existingSig?.last_seen_at ?? null;

    if (existingSig) {
      // Increment occurrence count
      signatureRecord = await this.failureSigRepo.incrementOccurrence(existingSig.id, isMainBranch, true);
      currentFlakinessScore = calculateFlakinessScore({
        sameShaRetryPasses: signatureRecord.same_sha_retry_passes,
        uniquePrsAffected: signatureRecord.unique_prs_affected,
        totalOccurrences: signatureRecord.total_occurrences,
        mainBranchOccurrences: signatureRecord.main_branch_occurrences,
        cleanedSnippet: evidence.cleanedSnippet,
        branchClass,
        hasCodeChangeIntersection,
      });

      await this.failureSigRepo.updateFlakinessAndCache({
        signatureId: signatureRecord.id,
        flakinessScore: currentFlakinessScore,
      });
    } else {
      // First occurrence of signature
      currentFlakinessScore = calculateFlakinessScore({
        sameShaRetryPasses: 0,
        uniquePrsAffected: 1,
        totalOccurrences: 1,
        mainBranchOccurrences: isMainBranch ? 1 : 0,
        cleanedSnippet: evidence.cleanedSnippet,
        branchClass,
        hasCodeChangeIntersection,
      });

      const embedding = await generateEmbedding(signatureObj.normalizedTemplate);
      const hasProviderEmbedding = !isDeterministicFallbackEmbedding(embedding);
      let semanticCachedCause: string | null = null;
      let semanticCachedCheck: string | null = null;

      if (hasProviderEmbedding) {
        try {
          const similarSigs = await this.failureSigRepo.findSimilarByEmbedding(repoId, embedding, 0.92, 1);
          if (similarSigs.length > 0 && similarSigs[0].cached_root_cause) {
            semanticCachedCause = similarSigs[0].cached_root_cause;
            semanticCachedCheck = similarSigs[0].cached_next_check;
            currentFlakinessScore = Math.max(currentFlakinessScore, similarSigs[0].flakiness_score);
          }
        } catch {
          // Continue gracefully if vector extension is unavailable
        }
      }

      signatureRecord = await this.failureSigRepo.upsert({
        repoId,
        signatureHash: signatureObj.signatureHash,
        normalizedTemplate: signatureObj.normalizedTemplate,
        testIdentifier: evidence.detectedTestIdentifier,
        errorCategory: 'test_assertion',
        embedding: hasProviderEmbedding ? embedding : undefined,
        flakinessScore: currentFlakinessScore,
        cachedRootCause: semanticCachedCause,
        cachedNextCheck: semanticCachedCheck,
      });
    }

    // 3. Evaluate Cache Hit Condition (valid < 6h, no modified file overlap)
    const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const lowerSnippet = evidence.cleanedSnippet.toLowerCase();
    const hasModifiedFileOverlap = modifiedFiles.some((f) => lowerSnippet.includes(f.toLowerCase()));
    const cacheHit = resolveDiagnosisCache({
      signatureHash: signatureObj.signatureHash,
      // Repository id is the tenant boundary for signatures and cached diagnoses.
      scopeKey: repoId,
      exact: signatureRecord.cached_root_cause ? {
        signatureHash: signatureObj.signatureHash,
        scopeKey: repoId,
        value: { rootCause: signatureRecord.cached_root_cause, nextCheck: signatureRecord.cached_next_check },
        lastSeenAt: previousSeenAt,
      } : null,
      now: Date.now(),
      ttlMs: 6 * 60 * 60 * 1000,
    });
    const isCached = Boolean(cacheHit && signatureRecord.cached_root_cause && previousSeenAt && new Date(previousSeenAt) >= sixHoursAgo && !hasModifiedFileOverlap);

    const intelligence: FailureIntelligence = {
      signatureHash: signatureObj.signatureHash,
      normalizedTemplate: signatureObj.normalizedTemplate,
      testIdentifier: signatureRecord.test_identifier || stepName,
      flakinessScore: currentFlakinessScore,
      flakinessClassification: assessFlakinessHeuristic({
        sameShaRetryPasses: signatureRecord.same_sha_retry_passes,
        uniquePrsAffected: signatureRecord.unique_prs_affected,
        totalOccurrences: signatureRecord.total_occurrences,
        mainBranchOccurrences: signatureRecord.main_branch_occurrences,
        cleanedSnippet: evidence.cleanedSnippet,
        partitionKey: `${repoId}:${workflowName}:${jobName}:${stepName}:${signatureObj.signatureHash}`,
        observations,
        now: observationNow,
      }).classification,
      totalOccurrences: signatureRecord.total_occurrences,
      sameShaRetryPasses: signatureRecord.same_sha_retry_passes,
      uniquePrsAffected: signatureRecord.unique_prs_affected,
      isCached,
      cachedRootCause: signatureRecord.cached_root_cause,
      cachedNextCheck: signatureRecord.cached_next_check,
    };

    return { intelligence, signatureRecord };
  }

  /**
   * Processes pass-on-retry confirmation for a successful commit SHA.
   */
  async recordRetryPasses(affectedSignatureIds: string[], cleanedSnippet: string): Promise<number> {
    for (const sigId of affectedSignatureIds) {
      const updatedSig = await this.failureSigRepo.incrementRetryPass(sigId);
      const recalculatedFlakiness = calculateFlakinessScore({
        sameShaRetryPasses: updatedSig.same_sha_retry_passes,
        uniquePrsAffected: updatedSig.unique_prs_affected,
        totalOccurrences: updatedSig.total_occurrences,
        mainBranchOccurrences: updatedSig.main_branch_occurrences,
        cleanedSnippet,
      });

      await this.failureSigRepo.updateFlakinessAndCache({
        signatureId: sigId,
        flakinessScore: recalculatedFlakiness,
      });
    }
    return affectedSignatureIds.length;
  }
}

