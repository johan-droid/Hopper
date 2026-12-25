/**
 * Repositories Router.
 * Manages repository listings, failure history feeds, and workspace linking.
 * Strictly enforces authentication and tenant isolation.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { WorkflowFailureRepository } from '../../db/repositories/workflow-failure.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { canAccessOrganization, canAccessRepository, UUID_REGEX } from '../middleware/tenant-access.js';
import { buildPaginationMeta, parsePaginationQuery } from '../middleware/pagination.js';
import { recordWorkspaceAudit } from '../../lib/telemetry/event-recorder.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';

export function createRepositoriesRouter(
  repoRepo: RepositoryRepository = new RepositoryRepository(),
  workflowFailureRepo: WorkflowFailureRepository = new WorkflowFailureRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  orgRepo: OrganizationRepository = new OrganizationRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // List repositories (optionally filtered by workspaceId or orgId)
  router.get('/', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawWorkspaceId =
        typeof req.query.workspaceId === 'string'
          ? req.query.workspaceId.trim()
          : typeof req.headers['x-workspace-id'] === 'string'
          ? req.headers['x-workspace-id'].trim()
          : '';
      const rawOrgId = typeof req.query.orgId === 'string' ? req.query.orgId.trim() : '';
      const workspaceId = rawWorkspaceId || undefined;
      const orgId = rawOrgId || undefined;
      const pagination = parsePaginationQuery(req.query as Record<string, unknown>, 100, 200);

      if (workspaceId) {
        if (!UUID_REGEX.test(workspaceId)) {
          throw ApiError.badRequest('Invalid workspaceId UUID');
        }
        // Assert workspace authorization
        const ws = await workspaceRepo.findById(workspaceId);
        if (!ws) {
          throw ApiError.notFound(`Workspace with ID ${workspaceId} not found`);
        }
        if (!ws.is_public) {
          const role = req.userProfileId ? await workspaceRepo.getUserRoleInWorkspace(workspaceId, req.userProfileId) : null;
          if (!role && ws.owner_id !== req.userProfileId) {
            throw ApiError.forbidden('You do not have access to this workspace');
          }
        }
        const pageOpts = pagination.requested
          ? { limit: pagination.limit, offset: pagination.offset }
          : undefined;
        const [repos, total] = await Promise.all([
          repoRepo.listByWorkspaceId(workspaceId, pageOpts),
          pagination.requested ? repoRepo.countByWorkspaceId(workspaceId) : Promise.resolve(0),
        ]);
        return res.json({
          success: true,
          count: repos.length,
          repositories: repos,
          ...(pagination.requested ? { pagination: buildPaginationMeta(pagination, total) } : {}),
        });
      }

      if (orgId) {
        if (!UUID_REGEX.test(orgId)) {
          throw ApiError.badRequest('Invalid orgId UUID');
        }
        const org = await orgRepo.findById(orgId);
        if (!org) {
          throw ApiError.notFound(`Organization with ID ${orgId} not found`);
        }
        const hasOrgAccess = await canAccessOrganization(workspaceRepo, org, req.userProfileId, {
          allowPublicRead: true,
        });
        if (!hasOrgAccess) {
          throw ApiError.forbidden('You do not have access to this organization');
        }
        const pageOpts = pagination.requested
          ? { limit: pagination.limit, offset: pagination.offset }
          : undefined;
        const [repos, total] = await Promise.all([
          repoRepo.listByOrgId(orgId, pageOpts),
          pagination.requested ? repoRepo.countByOrgId(orgId) : Promise.resolve(0),
        ]);
        return res.json({
          success: true,
          count: repos.length,
          repositories: repos,
          ...(pagination.requested ? { pagination: buildPaginationMeta(pagination, total) } : {}),
        });
      }

      // Default: List repositories across all accessible workspaces in a single SQL query (zero N+1)
      if (req.userProfileId) {
        const pageOpts = pagination.requested
          ? { limit: pagination.limit, offset: pagination.offset }
          : undefined;
        const [repos, total] = await Promise.all([
          repoRepo.listByUserId(req.userProfileId, pageOpts),
          pagination.requested ? repoRepo.countByUserId(req.userProfileId) : Promise.resolve(0),
        ]);
        return res.json({
          success: true,
          count: repos.length,
          repositories: repos,
          ...(pagination.requested ? { pagination: buildPaginationMeta(pagination, total) } : {}),
        });
      }

      return res.json({ success: true, count: 0, repositories: [] });
    } catch (err) {
      next(err);
    }
  });

  // Link repository to a workspace (owner or admin of both target workspace and repository)
  router.post('/:repoId/link-workspace', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { repoId } = req.params as { repoId: string };
      const { workspaceId } = req.body ?? {};

      if (!UUID_REGEX.test(repoId)) {
        throw ApiError.badRequest('Invalid repository ID UUID');
      }
      if (!workspaceId) {
        throw ApiError.badRequest('workspaceId is required in request body');
      }
      if (typeof workspaceId !== 'string' || !UUID_REGEX.test(workspaceId)) {
        throw ApiError.badRequest('Invalid workspaceId UUID');
      }

      // Verify target workspace exists and user has owner/admin role
      const ws = await workspaceRepo.findById(workspaceId);
      if (!ws) {
        throw ApiError.notFound(`Workspace with ID ${workspaceId} not found`);
      }
      const role = req.userProfileId ? await workspaceRepo.getUserRoleInWorkspace(workspaceId, req.userProfileId) : null;
      if (!['owner', 'admin'].includes(role || '') && ws.owner_id !== req.userProfileId) {
        throw ApiError.forbidden('Only workspace owners or admins can link repositories to this workspace');
      }

      const repo = await repoRepo.findById(repoId);
      if (!repo) {
        throw ApiError.notFound(`Repository with ID ${repoId} not found`);
      }

      // IDOR Defense: User must have owner/admin rights on repo's existing workspace or parent org workspace
      const hasRepoAccess = await canAccessRepository(
        workspaceRepo,
        orgRepo,
        repo,
        req.userProfileId,
        { allowedRoles: ['owner', 'admin'] }
      );

      if (!hasRepoAccess) {
        throw ApiError.forbidden('You do not have permission to transfer this repository');
      }

      let updated;
      try {
        updated = await repoRepo.linkWorkspace(repoId, workspaceId, repo.workspace_id ?? null);
      } catch (err) {
        if (err instanceof Error && /removed or changed/i.test(err.message)) {
          throw ApiError.conflict('Repository was updated concurrently. Please refresh and retry.');
        }
        throw err;
      }
      await recordWorkspaceAudit({
        workspaceId,
        actorProfileId: req.userProfileId,
        action: 'repository.linked_workspace',
        resourceType: 'repository',
        resourceId: repoId,
        metadata: { fullName: updated.full_name, previousWorkspaceId: repo.workspace_id || null },
        ipAddress: req.ip,
        requestId: req.headers['x-request-id'] as string | undefined,
      });
      res.json({ success: true, repository: updated });
    } catch (err) {
      next(err);
    }
  });

  // Repository failures endpoint - failure history feed with tenant verification
  router.get('/:repoId/failures', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { repoId } = req.params as { repoId: string };
      if (!UUID_REGEX.test(repoId)) {
        throw ApiError.badRequest('Invalid repository ID UUID');
      }

      const repo = await repoRepo.findById(repoId);
      if (!repo) {
        throw ApiError.notFound(`Repository with ID ${repoId} not found`);
      }

      // Verify tenant access to repository (fail-closed)
      const hasAccess = await canAccessRepository(workspaceRepo, orgRepo, repo, req.userProfileId, {
        allowPublicRead: true,
      });

      if (!hasAccess) {
        throw ApiError.forbidden('You do not have access to this repository');
      }

      const pagination = parsePaginationQuery(req.query as Record<string, unknown>, 100, 200);
      const [failures, total] = await Promise.all([
        workflowFailureRepo.listByRepoId(repoId, pagination.limit, pagination.offset),
        pagination.requested ? workflowFailureRepo.countByRepoId(repoId) : Promise.resolve(0),
      ]);

      res.json({
        repoId,
        failureCount: failures.length,
        failures: failures.map((failure: any) => ({
          id: failure.id,
          githubRunId: failure.github_run_id,
          githubJobId: failure.github_job_id,
          workflowName: failure.workflow_name,
          jobName: failure.job_name,
          failedStepName: failure.failed_step_name,
          commitSha: failure.commit_sha,
          branch: failure.branch,
          prNumber: failure.pr_number,
          actorLogin: failure.actor_login,
          exitCode: failure.exit_code,
          durationMs: failure.duration_ms,
          failedAt: failure.failed_at,
          sanitizedLogSnippet: scrubSecrets(failure.sanitized_log_snippet || ''),
        })),
        ...(pagination.requested ? { pagination: buildPaginationMeta(pagination, total) } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
