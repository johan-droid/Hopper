/**
 * Workflow Failures Router.
 * Resolves single workflow failures by UUID with strict tenant verification,
 * scrubbed log output, linked signature metadata, and attached diagnostic report.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { WorkflowFailureRepository } from '../../db/repositories/workflow-failure.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../../db/repositories/failure-signature.repository.js';
import { DiagnosticReportRepository } from '../../db/repositories/diagnostic-report.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { canAccessRepository, UUID_REGEX } from '../middleware/tenant-access.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';

export function createFailuresRouter(
  workflowFailureRepo: WorkflowFailureRepository = new WorkflowFailureRepository(),
  repoRepo: RepositoryRepository = new RepositoryRepository(),
  failureSigRepo: FailureSignatureRepository = new FailureSignatureRepository(),
  diagnosticReportRepo: DiagnosticReportRepository = new DiagnosticReportRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  orgRepo: OrganizationRepository = new OrganizationRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // GET /api/failures/:failureId — Single failure detail + linked diagnosis
  router.get('/:failureId', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const failureId = String(req.params.failureId || '').trim();
      if (!UUID_REGEX.test(failureId)) {
        throw ApiError.badRequest('Invalid failure ID UUID');
      }

      const failure = await workflowFailureRepo.findById(failureId);
      if (!failure) {
        throw ApiError.notFound(`Failure with ID ${failureId} not found`);
      }

      const repo = await repoRepo.findById(failure.repo_id);
      const hasAccess = await canAccessRepository(workspaceRepo, orgRepo, repo, req.userProfileId, {
        allowPublicRead: true,
      });

      if (!hasAccess) {
        throw ApiError.forbidden('You do not have access to this failure');
      }

      const [rawSignature, report] = await Promise.all([
        failure.signature_id ? failureSigRepo.findById(failure.signature_id) : Promise.resolve(null),
        diagnosticReportRepo.findByFailureId(failure.id),
      ]);
      // Defense-in-depth: never expose a signature linked from another repo.
      const signature = rawSignature && rawSignature.repo_id === failure.repo_id ? rawSignature : null;

      return res.json({
        success: true,
        failure: {
          id: failure.id,
          repositoryId: failure.repo_id,
          repoFullName: repo?.full_name || null,
          workflowName: failure.workflow_name,
          jobName: failure.job_name,
          failedStepName: failure.failed_step_name,
          branch: failure.branch,
          commitSha: failure.commit_sha?.trim(),
          prNumber: failure.pr_number,
          actorLogin: failure.actor_login,
          githubRunId: failure.github_run_id,
          githubJobId: failure.github_job_id,
          githubRunAttempt: failure.github_run_attempt,
          durationMs: failure.duration_ms,
          exitCode: failure.exit_code,
          failedAt: failure.failed_at,
          sanitizedLogSnippet: scrubSecrets(failure.sanitized_log_snippet || ''),
          signatureId: failure.signature_id,
          signatureHash: signature?.signature_hash?.trim() || null,
          errorCategory: signature?.error_category || null,
          flakinessScore:
            signature?.flakiness_score !== undefined
              ? Number(signature.flakiness_score)
              : null,
        },
        report: report
          ? {
              id: report.id,
              failureId: report.failure_id,
              rootCauseClues: scrubSecrets(report.root_cause_clues || ''),
              likelyFlakyTest: report.likely_flaky_test,
              flakyConfidence: Number(report.flaky_confidence ?? 0),
              relevantLogLines: Array.isArray(report.relevant_log_lines)
                ? report.relevant_log_lines.map((line) => ({
                    ...line,
                    content: scrubSecrets(String(line.content || '')),
                    explanation: scrubSecrets(String(line.explanation || '')),
                  }))
                : [],
              suggestedNextCheck: scrubSecrets(report.suggested_next_check || ''),
              llmModelUsed: report.llm_model_used,
              promptTokens: report.prompt_tokens,
              completionTokens: report.completion_tokens,
              createdAt: report.created_at,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
