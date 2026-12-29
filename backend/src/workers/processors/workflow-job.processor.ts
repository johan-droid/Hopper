/**
 * Workflow Job Processor (transport-agnostic consumer core).
 *
 * Previously a BullMQ `Job` handler. The business logic is now independent of
 * any queue library so the same function is executed by:
 *   - the Vercel Queues push consumer
 *   - the cron drain (PostgreSQL job store)
 *   - the local polling worker
 *
 * Preserved behaviour: log extraction, secret redaction, failure
 * fingerprinting, flakiness scoring, AI diagnosis, database persistence,
 * GitHub PR comments and budget accounting (all inside HopperEngine), plus the
 * matrix-burst diagnosis lock.
 */

import {
  WorkflowJobEventData,
  JobDiagnosticResult,
  buildWorkflowJobIdempotencyKey,
} from '../../queue/types.js';
import { CanonicalCIEvent, HopperEngineDependencies } from '../../engine/index.js';
import {
  BLACK_BOX_VERSION,
  createBlackBox,
  type CiEventBlackBoxOutput,
} from '../../black-box/index.js';
import { normalizeFailureLog } from '../../lib/parser/ci-log-pipeline.js';
import {
  acquireDiagnosisLock,
  releaseDiagnosisLock,
  completeDiagnosisLock,
  getCoalescedDiagnosis,
  DiagnosisLock,
} from '../../queue/coordination.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { enqueueSlackAlertJob } from '../../queue/ci-queue.js';
import { getHighFlakinessThreshold } from './slack-alert.processor.js';

export interface ProcessorDependencies extends HopperEngineDependencies {
  enqueueAlert?: (event: WorkflowJobEventData) => Promise<unknown>;
}

export interface ProcessorContext {
  /** Durable job row id, used for correlation in logs. */
  jobId?: string;
}

export async function processWorkflowJob(
  jobData: WorkflowJobEventData,
  deps: ProcessorDependencies = {},
  context: ProcessorContext = {}
): Promise<JobDiagnosticResult> {
  const blackBox = createBlackBox({ ciEvent: { engineDeps: deps } });

  // Matrix Burst Lock: prevent parallel matrix failures sharing one fingerprint
  // from calling the LLM simultaneously. Contention is *deferred*, not failed.
  let diagnosisLock: DiagnosisLock | null = null;

  if (jobData.conclusion === 'failure') {
    const rawLog = jobData.rawLog || '';
    const { fingerprint: signatureObj } = normalizeFailureLog(rawLog, jobData.jobName, jobData.stepName);

    const repoRepo = deps.repoRepo || new RepositoryRepository(deps.executor);
    let repoId = `repo-${jobData.githubRepoId}`;
    try {
      if (typeof repoRepo.findByGithubRepoId === 'function') {
        const repo = await repoRepo.findByGithubRepoId(jobData.githubRepoId);
        if (repo?.id) repoId = repo.id;
      }
    } catch {
      // Offline / mocked executor fallback
    }

    diagnosisLock = await acquireDiagnosisLock(
      repoId,
      `${jobData.commitSha}:${signatureObj.signatureHash}`
    );
    if (!diagnosisLock.acquired) {
      const coalescedReportId = await getCoalescedDiagnosis(diagnosisLock.key);
      if (coalescedReportId) {
        return {
          status: 'diagnosed',
          signatureHash: signatureObj.signatureHash,
          reportId: coalescedReportId,
          reason: 'Coalesced identical matrix burst failure to existing diagnostic report',
        };
      }
      return {
        status: 'deferred',
        reason: 'Another matrix job is diagnosing an identical failure signature',
      };
    }
  }

  try {
    const canonicalEvent: CanonicalCIEvent = {
      eventId:
        context.jobId ||
        `job-${jobData.githubJobId}-${jobData.githubRunAttempt}`,
      source: 'github',
      installationId: jobData.installationId,
      orgLogin: jobData.orgLogin,
      accountType: jobData.accountType,
      githubRepoId: jobData.githubRepoId,
      repoFullName: jobData.repoFullName,
      githubRunId: jobData.githubRunId,
      githubJobId: jobData.githubJobId,
      githubRunAttempt: jobData.githubRunAttempt,
      sourceEvent: jobData.sourceEvent,
      workflowName: jobData.workflowName,
      jobName: jobData.jobName,
      stepName: jobData.stepName,
      conclusion: jobData.conclusion,
      commitSha: jobData.commitSha,
      branch: jobData.branch,
      prNumber: jobData.prNumber ?? undefined,
      actorLogin: jobData.actorLogin ?? undefined,
      rawLog: jobData.rawLog,
      modifiedFiles: jobData.modifiedFiles,
      runUrl: jobData.runUrl,
      timestamp: jobData.observedAt || new Date().toISOString(),
    };

    const outcome = await blackBox.execute({
      schemaVersion: BLACK_BOX_VERSION,
      operation: 'ci_event',
      correlationId: canonicalEvent.eventId,
      idempotencyKey: buildWorkflowJobIdempotencyKey(jobData),
      event: canonicalEvent,
      rawLog: jobData.rawLog,
      modifiedFiles: jobData.modifiedFiles,
    });

    if (outcome.cause) {
      throw outcome.cause;
    }

    const ciPayload = outcome.result.payload as CiEventBlackBoxOutput | undefined;
    if (!ciPayload) {
      throw new Error(outcome.result.error?.message || 'Black Box CI event execution failed without payload');
    }

    const result = {
      status: ciPayload.engineStatus,
      signatureHash: ciPayload.signatureHash,
      flakinessScore: ciPayload.flakinessScore,
      failureId: ciPayload.failureId,
      reportId: ciPayload.reportId,
      prComment: ciPayload.prComment,
      reason: outcome.result.reason,
      flakinessClassification: ciPayload.flakinessClassification,
      deliveryWarnings: ciPayload.deliveryWarnings,
    };

    if (result.status === 'diagnosed' && result.reportId && diagnosisLock) {
      await completeDiagnosisLock(diagnosisLock.key, diagnosisLock.token, result.reportId);
    }

    if (
      result.status === 'diagnosed' &&
      jobData.conclusion === 'failure' &&
      (result.flakinessScore ?? 0) >= getHighFlakinessThreshold()
    ) {
      try {
        const orgRepo = deps.orgRepo || new OrganizationRepository(deps.executor);
        const org =
          typeof orgRepo.findByGithubInstallationId === 'function'
            ? await orgRepo.findByGithubInstallationId(jobData.installationId)
            : null;
        if (org?.slack_webhook_url || org?.discord_webhook_url) {
          const enqueue = deps.enqueueAlert ?? enqueueSlackAlertJob;
          await enqueue(jobData);
        }
      } catch (alertErr) {
        console.warn('[WorkflowJobProcessor] Non-fatal error enqueueing Slack/Discord alert:', alertErr);
      }
    }

    return {
      status: result.status as JobDiagnosticResult['status'],
      signatureHash: result.signatureHash,
      flakinessScore: result.flakinessScore,
      failureId: result.failureId,
      reportId: result.reportId,
      prComment: result.prComment,
      reason: result.reason,
      flakinessClassification: result.flakinessClassification,
      deliveryWarning: result.deliveryWarnings?.join('; '),
    };
  } finally {
    if (diagnosisLock) {
      const coalesced = await getCoalescedDiagnosis(diagnosisLock.key);
      if (!coalesced) {
        await releaseDiagnosisLock(diagnosisLock.key, diagnosisLock.token);
      }
    }
  }
}
