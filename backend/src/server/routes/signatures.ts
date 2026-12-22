/**
 * Failure Signatures Router.
 * Surfaces cross-run timelines and flakiness telemetry for deduplicated error signatures.
 * Strictly enforces authentication and tenant isolation.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { FailureSignatureRepository } from '../../db/repositories/failure-signature.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { canAccessRepository, UUID_REGEX } from '../middleware/tenant-access.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';

const SIGNATURE_HASH_REGEX = /^[A-Za-z0-9:._-]{1,128}$/;

export function createSignaturesRouter(
  failureSigRepo: FailureSignatureRepository = new FailureSignatureRepository(),
  repoRepo: RepositoryRepository = new RepositoryRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  orgRepo: OrganizationRepository = new OrganizationRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // Signatures endpoint - accepts either signature UUID id OR signature_hash string
  router.get('/:id', auth, async (req: Request, res: Response, next: NextFunction) => {
    let rawId: string;
    try {
      rawId = decodeURIComponent(String(req.params.id || '')).trim();
    } catch {
      return next(ApiError.badRequest('Invalid signature identifier encoding'));
    }

    try {
      let signature = null;

      if (UUID_REGEX.test(rawId)) {
        signature = await failureSigRepo.findById(rawId);
        if (!signature) {
          throw ApiError.notFound(`Failure signature with ID ${rawId} not found`);
        }

        const repo = await repoRepo.findById(signature.repo_id);
        const hasAccess = await canAccessRepository(workspaceRepo, orgRepo, repo, req.userProfileId, {
          allowPublicRead: true,
        });
        if (!hasAccess) {
          throw ApiError.forbidden('You do not have access to this signature');
        }
      } else {
        if (!SIGNATURE_HASH_REGEX.test(rawId)) {
          throw ApiError.notFound(`Failure signature ${rawId.slice(0, 64)} not found`);
        }
        signature = await failureSigRepo.findAccessibleByHash(rawId, req.userProfileId);
        if (!signature) {
          const existsElsewhere = await failureSigRepo.existsByHash(rawId);
          if (existsElsewhere) {
            throw ApiError.forbidden('You do not have access to this signature');
          }
          throw ApiError.notFound(`Failure signature ${rawId} not found`);
        }
      }

      // Get signature details with cross-run timeline
      const signatureData = await failureSigRepo.findWithCrossRunTimeline(signature.id, 50);

      return res.json({
        id: signatureData.signature.id,
        signatureHash: signatureData.signature.signature_hash?.trim(),
        normalizedTemplate: signatureData.signature.normalized_template,
        testIdentifier: signatureData.signature.test_identifier,
        errorCategory: signatureData.signature.error_category,
        flakinessScore:
          typeof signatureData.signature.flakiness_score === 'string'
            ? parseFloat(signatureData.signature.flakiness_score)
            : Number(signatureData.signature.flakiness_score || 0),
        totalOccurrences: signatureData.signature.total_occurrences,
        mainBranchOccurrences: signatureData.signature.main_branch_occurrences,
        uniquePrsAffected: signatureData.signature.unique_prs_affected,
        sameShaRetryPasses: signatureData.signature.same_sha_retry_passes,
        cachedRootCause: signatureData.signature.cached_root_cause
          ? scrubSecrets(signatureData.signature.cached_root_cause)
          : null,
        cachedNextCheck: signatureData.signature.cached_next_check
          ? scrubSecrets(signatureData.signature.cached_next_check)
          : null,
        firstSeenAt: signatureData.signature.first_seen_at,
        lastSeenAt: signatureData.signature.last_seen_at,
        occurrenceCount: signatureData.occurrenceCount,
        crossRunTimeline: signatureData.failures.map((failure: any) => ({
          id: failure.id,
          githubRunId: failure.github_run_id,
          githubJobId: failure.github_job_id,
          workflowName: failure.workflow_name,
          jobName: failure.job_name,
          failedStepName: failure.failed_step_name,
          commitSha: failure.commit_sha?.trim(),
          branch: failure.branch,
          prNumber: failure.pr_number,
          exitCode: failure.exit_code,
          durationMs: failure.duration_ms,
          failedAt: failure.failed_at,
          sanitizedLogSnippet: scrubSecrets(failure.sanitized_log_snippet || ''),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
