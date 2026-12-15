/**
 * Dashboard Router.
 * Aggregates tenant metrics, quota consumption, and flaky test leaderboards.
 * Strictly enforces authentication and tenant isolation.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../../db/repositories/failure-signature.repository.js';
import { WorkflowFailureRepository } from '../../db/repositories/workflow-failure.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { canAccessOrganization } from '../middleware/tenant-access.js';

export function createDashboardRouter(
  orgRepo: OrganizationRepository = new OrganizationRepository(),
  repoRepo: RepositoryRepository = new RepositoryRepository(),
  failureSigRepo: FailureSignatureRepository = new FailureSignatureRepository(),
  _workflowFailureRepo: WorkflowFailureRepository = new WorkflowFailureRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // Dashboard endpoint - secured by organization membership
  router.get('/:orgSlug', auth, async (req: Request, res: Response, next: NextFunction) => {
    const { orgSlug } = req.params;

    try {
      const org = await orgRepo.findByLogin(orgSlug as string);
      if (!org) {
        throw ApiError.notFound(`Organization with login ${orgSlug} not found`);
      }

      // Fail-closed tenant access check: org must belong to an accessible workspace
      const hasAccess = await canAccessOrganization(workspaceRepo, org, req.userProfileId, {
        allowPublicRead: true,
      });

      if (!hasAccess) {
        throw ApiError.forbidden(`You do not have access to organization ${orgSlug}`);
      }

      // Get tenant stats
      const tenantStats = {
        monthlyRunLimit: org.monthly_run_limit,
        runsUsedThisPeriod: org.runs_used_this_period,
      };

      // Get flaky test leaderboard - batched indexed queries (zero N+1)
      const repos = await repoRepo.listByOrgId(org.id);
      const repoIds = repos.map((repo) => repo.id);

      const flakyTestLeaderboard: Array<{
        rank: number;
        identifier: string;
        flakinessScore: number;
        occurrences30d: number;
        occurrences90d: number;
        sameShaRetryPasses: number;
        lastSeen: string;
        sigId?: string;
      }> = [];

      if (repoIds.length > 0) {
        const top10 = await failureSigRepo.findTopFlakyForRepos(repoIds, 10);
        const recentCounts = await failureSigRepo.countRecentFailuresBySignatureIds(
          top10.map((s) => s.id)
        );

        for (let i = 0; i < top10.length; i++) {
          const sig = top10[i];
          const counts = recentCounts.get(sig.id);
          const sameShaRetryPasses = sig.same_sha_retry_passes || 0;

          flakyTestLeaderboard.push({
            rank: i + 1,
            identifier: sig.test_identifier || `${sig.normalized_template} > test`,
            flakinessScore:
              typeof sig.flakiness_score === 'string'
                ? parseFloat(sig.flakiness_score)
                : Number(sig.flakiness_score || 0),
            occurrences30d: counts?.count30d ?? 0,
            occurrences90d: counts?.count90d ?? 0,
            sameShaRetryPasses,
            lastSeen: sig.last_seen_at
              ? new Date(sig.last_seen_at).toISOString()
              : new Date().toISOString(),
            sigId: sig.id,
          });
        }
      }

      res.json({
        orgSlug,
        plan: org.plan,
        monthlyRunsLimit: tenantStats.monthlyRunLimit,
        runsUsedThisPeriod: tenantStats.runsUsedThisPeriod,
        flakyTestLeaderboard,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
