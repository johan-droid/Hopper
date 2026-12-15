/**
 * Organizations Router.
 * Exposes tenant-isolated organization quota, plan tier, and GitHub installation metadata
 * without ever leaking payment customer tokens or webhook secrets.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { canAccessWorkspace, UUID_REGEX } from '../middleware/tenant-access.js';
import { Organization } from '../../db/types.js';

function sanitizeOrganizationForClient(org: Organization) {
  return {
    id: org.id,
    workspace_id: org.workspace_id ?? null,
    github_installation_id: Number(org.github_installation_id),
    slug: org.github_account_login,
    login: org.github_account_login,
    account_type: org.github_account_type,
    plan: org.plan,
    monthly_run_limit: Number(org.monthly_run_limit ?? 0),
    runs_used_this_period: Number(org.runs_used_this_period ?? 0),
    billing_period_reset_at: org.billing_period_reset_at,
    installation_status: org.installation_status ?? 'active',
    auto_retry_policy: Boolean(org.auto_retry_policy),
    has_slack_webhook: Boolean(org.slack_webhook_url),
    has_discord_webhook: Boolean(org.discord_webhook_url),
    created_at: org.created_at,
    updated_at: org.updated_at,
  };
}

export function createOrganizationsRouter(
  orgRepo: OrganizationRepository = new OrganizationRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // GET /api/organizations?workspaceId=...
  router.get('/', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workspaceId =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
          ? req.query.workspaceId.trim()
          : (req.headers['x-workspace-id'] as string | undefined)?.trim();

      if (workspaceId) {
        if (!UUID_REGEX.test(workspaceId)) {
          throw ApiError.badRequest('Invalid workspaceId UUID');
        }
        const ws = await workspaceRepo.findById(workspaceId);
        if (!ws) {
          throw ApiError.notFound(`Workspace with ID ${workspaceId} not found`);
        }
        const allowed = await canAccessWorkspace(workspaceRepo, workspaceId, req.userProfileId, {
          allowPublicRead: true,
        });
        if (!allowed) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
        const orgs = await orgRepo.listByWorkspaceId(workspaceId);
        return res.json({
          success: true,
          count: orgs.length,
          organizations: orgs.map(sanitizeOrganizationForClient),
        });
      }

      if (!req.userProfileId) {
        return res.json({ success: true, count: 0, organizations: [] });
      }

      const orgs = await orgRepo.listByUserWorkspaces(req.userProfileId);
      return res.json({
        success: true,
        count: orgs.length,
        organizations: orgs.map(sanitizeOrganizationForClient),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
