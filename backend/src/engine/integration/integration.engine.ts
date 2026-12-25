/**
 * B7. Integration Engine — External CI/CD & Notification Adapters.
 * Responsibilities:
 * - Manages GitHub App installation token generation and API client requests.
 * - Streams raw logs from GitHub Actions API or test fixtures.
 * - Retrieves modified commit files for context correlation.
 * - Renders and upserts sticky markdown comments to GitHub Pull Requests.
 * - Dispatches Slack / Discord notifications.
 */

import { getInstallationToken, isSyntheticGitHubInstallationToken } from '../../lib/github/app-auth.js';
import { defaultGitHubApiClient } from '../../lib/github/api-client.js';
import { RequestPriority } from '../../lib/github/rate-limiter.js';
import {
  fetchJobLogStream,
  fetchCommitModifiedFiles,
  fetchCommitDiff,
  fetchWorkflowDefinition,
  SAMPLE_RAW_LOGS,
} from '../../lib/github/log-fetcher.js';
import {
  renderGitHubPrComment,
  upsertPrStickyComment,
  createGitHubCheckRun,
  triggerWorkflowRerun,
  CheckRunResult,
  TriggerRerunResult,
} from '../../lib/github/pr-reporter.js';
import { DiagnosisOutput } from '../../lib/ai/diagnose.js';
import { PermanentJobError, TransientRetryableError } from '../../queue/types.js';

export class IntegrationEngine {
  /**
   * Retrieves raw log content for a failed job.
   */
  async fetchRawLog(params: {
    installationId: number;
    repoFullName: string;
    githubJobId: number;
    githubRunId?: number;
    sourceEvent?: 'workflow_job' | 'workflow_run';
    providedLog?: string;
  }): Promise<string> {
    if (params.providedLog) {
      return params.providedLog;
    }

    try {
      const token = await getInstallationToken(params.installationId);
      return await fetchJobLogStream({
        installationId: params.installationId,
        installationToken: token,
        repoFullName: params.repoFullName,
        jobId: params.githubJobId,
        githubRunId: params.githubRunId,
        workflowRunEvent: params.sourceEvent === 'workflow_run',
      });
    } catch (error) {
      if (error instanceof PermanentJobError || error instanceof TransientRetryableError || process.env.NODE_ENV === 'production') {
        throw error;
      }
      // In offline / test environments without GitHub App credentials, fall back to sample
      return SAMPLE_RAW_LOGS.jest_assertion_fail;
    }
  }

  /**
   * Retrieves modified files for the failure commit.
   */
  async fetchModifiedFiles(params: {
    installationId: number;
    repoFullName: string;
    commitSha: string;
    providedFiles?: string[];
  }): Promise<string[]> {
    if (params.providedFiles && params.providedFiles.length > 0) {
      return params.providedFiles;
    }

    try {
      const token = await getInstallationToken(params.installationId);
      return await fetchCommitModifiedFiles({
        installationId: params.installationId,
        installationToken: token,
        repoFullName: params.repoFullName,
        commitSha: params.commitSha,
      });
    } catch {
      return [];
    }
  }

  /**
   * Retrieves the raw unified git diff for the commit to correlate code changes
   * with failure stack traces.
   */
  async fetchCommitDiff(params: {
    installationId: number;
    repoFullName: string;
    commitSha: string;
  }): Promise<string> {
    try {
      const token = await getInstallationToken(params.installationId);
      return await fetchCommitDiff({
        installationId: params.installationId,
        installationToken: token,
        repoFullName: params.repoFullName,
        commitSha: params.commitSha,
      });
    } catch {
      return '';
    }
  }

  /**
   * Retrieves the workflow YAML definition from the repository.
   */
  async fetchWorkflowDefinition(params: {
    installationId: number;
    repoFullName: string;
    workflowPathOrName: string;
    ref?: string;
  }): Promise<string | null> {
    try {
      const token = await getInstallationToken(params.installationId);
      return await fetchWorkflowDefinition({
        installationId: params.installationId,
        installationToken: token,
        repoFullName: params.repoFullName,
        workflowPathOrName: params.workflowPathOrName,
        ref: params.ref,
      });
    } catch {
      return null;
    }
  }

  /**
   * Resolves the open PR number for a commit SHA when `workflow_job` payloads
   * omit `workflow_run.pull_requests`. Best-effort; returns undefined on failure.
   */
  async resolvePrNumberForCommit(params: {
    installationId: number;
    repoFullName: string;
    commitSha: string;
  }): Promise<number | undefined> {
    if (!params.repoFullName || !params.commitSha) return undefined;
    try {
      const token = await getInstallationToken(params.installationId);
      if (!token || isSyntheticGitHubInstallationToken(token)) return undefined;
      const url = `https://api.github.com/repos/${params.repoFullName}/commits/${encodeURIComponent(params.commitSha)}/pulls`;
      const response = await defaultGitHubApiClient.request<Array<{ number?: number; state?: string }>>(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
        },
        installationId: params.installationId,
        resource: 'core',
        priority: RequestPriority.TIER_2_HIGH,
        timeoutMs: 8_000,
      });
      const pulls = Array.isArray(response.data) ? response.data : [];
      const openPr = pulls.find((p) => p?.state === 'open' && typeof p.number === 'number');
      const firstPr = openPr ?? pulls.find((p) => typeof p?.number === 'number');
      return typeof firstPr?.number === 'number' ? firstPr.number : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Renders sticky PR comment and posts/upserts to GitHub if prNumber is present.
   */
  async publishPullRequestComment(params: {
    installationId: number;
    reportId?: string;
    repoFullName: string;
    workflowName: string;
    jobName: string;
    stepName: string;
    commitSha: string;
    prNumber?: number;
    runUrl?: string;
    signatureHash: string;
    flakinessScore: number;
    historicalStats: {
      totalOccurrences: number;
      uniquePrsAffected: number;
      sameShaRetryPasses: number;
    };
    flakinessClassification?: 'deterministic' | 'flaky' | 'infra_transient' | 'insufficient_data';
    diagnosis: DiagnosisOutput;
  }): Promise<{ commentText: string; githubCommentId?: number; publicationWarning?: string }> {
    const baseUrl = (
      process.env.FRONTEND_URL ||
      process.env.APP_URL ||
      'https://hopper-rho.vercel.app'
    ).replace(/\/$/, '');
    const commentText = renderGitHubPrComment({
      repoFullName: params.repoFullName,
      workflowName: params.workflowName,
      jobName: params.jobName,
      stepName: params.stepName,
      commitSha: params.commitSha,
      runUrl: params.runUrl || `https://github.com/${params.repoFullName}/actions`,
      dashboardReportUrl: `${baseUrl}/app/investigations/${params.signatureHash}`,
      flakinessScore: params.flakinessScore,
      historicalStats: params.historicalStats,
      flakinessClassification: params.flakinessClassification,
      diagnosis: params.diagnosis,
    });

    let githubCommentId: number | undefined;
    let publicationWarning: string | undefined;

    if (params.prNumber) {
      try {
        const token = await getInstallationToken(params.installationId);
        const res = await upsertPrStickyComment({
          installationId: params.installationId,
          reportId: params.reportId,
          installationToken: token,
          repoFullName: params.repoFullName,
          prNumber: params.prNumber,
          markdownContent: commentText,
        });
        githubCommentId = res.commentId || undefined;
        if (res.status !== 'succeeded') {
          publicationWarning = `PR comment delivery ${res.status}: ${res.error || 'GitHub did not accept the comment'}`;
        }
      } catch (err: any) {
        console.warn(`[IntegrationEngine] Failed to post sticky PR comment: ${err.message}`);
        publicationWarning = 'PR comment delivery failed; the diagnosis was saved.';
      }
    }

    return { commentText, githubCommentId, publicationWarning };
  }

  /**
   * Publishes inline annotations and status to GitHub Checks API.
   */
  async createCheckRun(params: {
    installationId: number;
    reportId?: string;
    repoFullName: string;
    commitSha: string;
    name?: string;
    diagnosis: DiagnosisOutput;
    flakinessScore: number;
  }): Promise<CheckRunResult> {
    try {
      const token = await getInstallationToken(params.installationId);
      return await createGitHubCheckRun({
        installationId: params.installationId,
        reportId: params.reportId,
        installationToken: token,
        repoFullName: params.repoFullName,
        commitSha: params.commitSha,
        name: params.name,
        diagnosis: params.diagnosis,
        flakinessScore: params.flakinessScore,
      });
    } catch {
      return { checkRunId: 0, status: 'permanent_failure' };
    }
  }

  /**
   * Automatically re-runs failed jobs for confirmed flaky tests (>85%) when policy is enabled.
   */
  async triggerWorkflowRerun(params: {
    installationId: number;
    reportId?: string;
    repoFullName: string;
    runId: number;
    flakinessScore: number;
    autoRetryPolicy?: boolean;
  }): Promise<TriggerRerunResult> {
    try {
      const token = await getInstallationToken(params.installationId);
      return await triggerWorkflowRerun({
        installationId: params.installationId,
        reportId: params.reportId,
        installationToken: token,
        repoFullName: params.repoFullName,
        runId: params.runId,
        flakinessScore: params.flakinessScore,
        autoRetryPolicy: params.autoRetryPolicy,
      });
    } catch (err: any) {
      return { triggered: false, reason: err.message, status: 'permanent_failure' };
    }
  }
}

