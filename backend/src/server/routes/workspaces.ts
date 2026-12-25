import { Router, Request, Response } from 'express';
import { z } from 'zod';
import {
  WorkspaceRepository,
  LastOwnerConflictError,
  OwnerPrivilegeRequiredError,
  WorkspaceMemberNotFoundError,
} from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { WorkflowFailureRepository } from '../../db/repositories/workflow-failure.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { requireWorkspaceRole } from '../middleware/rbac.js';
import { UUID_REGEX } from '../middleware/tenant-access.js';
import { ApiError } from '../middleware/error-handler.js';
import { buildPaginationMeta, parsePaginationQuery } from '../middleware/pagination.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';
import { UserRole } from '../../db/types.js';
import { recordWorkspaceAudit } from '../../lib/telemetry/event-recorder.js';

const CreateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(1, 'Workspace name is required').max(120),
    type: z.enum(['personal', 'organization']).optional().default('organization'),
    description: z.string().max(500).nullable().optional(),
    isPublic: z.boolean().optional().default(false),
  })
  .strict();

const UpdateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(500).nullable().optional(),
    isPublic: z.boolean().optional(),
  })
  .strict();

const AddMemberSchema = z
  .object({
    userId: z.string().uuid('Valid member userId UUID is required'),
    role: z.enum(['owner', 'admin', 'developer', 'viewer']).optional().default('developer'),
  })
  .strict();

const UpdateMemberRoleSchema = z
  .object({
    role: z.enum(['owner', 'admin', 'developer', 'viewer']),
  })
  .strict();

const LinkOrgSchema = z
  .object({
    orgId: z.string().uuid('Valid orgId UUID is required'),
  })
  .strict();

export function createWorkspaceRouter(
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  orgRepo: OrganizationRepository = new OrganizationRepository(),
  repoRepo: RepositoryRepository = new RepositoryRepository(),
  workflowFailureRepo: WorkflowFailureRepository = new WorkflowFailureRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  const translateOwnerGuardError = (err: unknown): never => {
    if (err instanceof OwnerPrivilegeRequiredError) {
      throw ApiError.forbidden(err.message);
    }
    if (err instanceof LastOwnerConflictError) {
      throw ApiError.conflict(err.message);
    }
    if (err instanceof WorkspaceMemberNotFoundError) {
      throw ApiError.notFound(err.message);
    }
    throw err;
  };

  router.param('id', (req, _res, next, id) => {
    if (!UUID_REGEX.test(id)) return next(ApiError.badRequest('Invalid workspace ID UUID'));
    next();
  });
  router.param('userId', (req, _res, next, id) => {
    if (!UUID_REGEX.test(id)) return next(ApiError.badRequest('Invalid member user ID UUID'));
    next();
  });

  // List all workspaces for the authenticated user
  router.get('/', auth, async (req: Request, res: Response, next) => {
    try {
      if (!req.userProfileId) {
        // Automatically ensure user profile exists
        const profile = await userProfileRepo.upsert({
          userId: req.user!.id,
          username: req.user!.email ? req.user!.email.split('@')[0] : `user-${req.user!.id.slice(0, 8)}`,
        });
        req.userProfileId = profile.id;
      }

      const workspaces = await workspaceRepo.listByUserId(req.userProfileId);
      res.json({ success: true, count: workspaces.length, workspaces });
    } catch (err) {
      next(err);
    }
  });

  // Create a new workspace
  router.post('/', auth, async (req: Request, res: Response, next) => {
    try {
      const parsed = CreateWorkspaceSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid workspace payload', parsed.error.flatten());
      }
      const { name, type, description, isPublic } = parsed.data;

      if (!req.userProfileId) {
        const profile = await userProfileRepo.upsert({
          userId: req.user!.id,
          username: req.user!.email ? req.user!.email.split('@')[0] : `user-${req.user!.id.slice(0, 8)}`,
        });
        req.userProfileId = profile.id;
      }

      const workspace = await workspaceRepo.create({
        name: name.trim(),
        type: type === 'personal' ? 'personal' : 'organization',
        ownerId: req.userProfileId,
        description: description || null,
        isPublic: Boolean(isPublic),
      });

      // Update current workspace if none selected
      await userProfileRepo.updateCurrentWorkspace(req.userProfileId, workspace.id);
      await recordWorkspaceAudit({
        workspaceId: workspace.id,
        actorProfileId: req.userProfileId,
        action: 'workspace.created',
        resourceType: 'workspace',
        resourceId: workspace.id,
        metadata: { name: workspace.name, type: workspace.type, isPublic: workspace.is_public },
        ipAddress: req.ip,
        requestId: req.headers['x-request-id'] as string | undefined,
      });

      res.status(201).json({ success: true, workspace });
    } catch (err) {
      next(err);
    }
  });

  // Get workspace by ID
  router.get('/:id', auth, async (req: Request, res: Response, next) => {
    try {
      const id = req.params.id as string;
      const workspace = await workspaceRepo.findById(id);
      if (!workspace) {
        throw ApiError.notFound(`Workspace with ID ${id} not found`);
      }

      // Check membership or public visibility
      if (!workspace.is_public) {
        if (!req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this private workspace');
        }
        const role = await workspaceRepo.getUserRoleInWorkspace(id, req.userProfileId);
        if (!role && workspace.owner_id !== req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this private workspace');
        }
      }

      res.json({ success: true, workspace });
    } catch (err) {
      next(err);
    }
  });

  // Update workspace
  router.patch(
    '/:id',
    auth,
    requireWorkspaceRole(['owner', 'admin'], workspaceRepo),
    async (req: Request, res: Response, next) => {
      try {
        const id = req.params.id as string;
        const parsed = UpdateWorkspaceSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw ApiError.badRequest('Invalid workspace update payload', parsed.error.flatten());
        }
        const { name, description, isPublic } = parsed.data;

        let updated;
        try {
          updated = await workspaceRepo.update(id, {
            name: name ? name.trim() : undefined,
            description,
            isPublic,
          });
        } catch (err) {
          if (err instanceof Error && /not found/i.test(err.message)) {
            throw ApiError.notFound(`Workspace with ID ${id} not found`);
          }
          throw err;
        }
        await recordWorkspaceAudit({
          workspaceId: id,
          actorProfileId: req.userProfileId,
          action: 'workspace.updated',
          resourceType: 'workspace',
          resourceId: id,
          metadata: { name: updated.name, isPublic: updated.is_public },
          ipAddress: req.ip,
          requestId: req.headers['x-request-id'] as string | undefined,
        });

        res.json({ success: true, workspace: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // Delete workspace (owner only)
  router.delete(
    '/:id',
    auth,
    requireWorkspaceRole(['owner'], workspaceRepo),
    async (req: Request, res: Response, next) => {
      try {
        const id = req.params.id as string;
        await workspaceRepo.delete(id);
        res.json({ success: true, message: `Workspace ${id} deleted successfully` });
      } catch (err) {
        next(err);
      }
    }
  );

  // List workspace members
  router.get(
    '/:id/members',
    auth,
    requireWorkspaceRole(['owner', 'admin', 'developer', 'member', 'viewer'] as UserRole[], workspaceRepo),
    async (req: Request, res: Response, next) => {
      try {
        const id = req.params.id as string;
        const members = await workspaceRepo.getMembers(id);
        res.json({ success: true, count: members.length, members });
      } catch (err) {
        next(err);
      }
    }
  );

  // Add member to workspace
  router.post(
    '/:id/members',
    auth,
    requireWorkspaceRole(['owner', 'admin'], workspaceRepo),
    async (req: Request, res: Response, next) => {
      try {
        const id = req.params.id as string;
        const parsed = AddMemberSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw ApiError.badRequest('Invalid member payload', parsed.error.flatten());
        }
        const { userId, role } = parsed.data;

        const actorRole = await workspaceRepo.getUserRoleInWorkspace(id, req.userProfileId!);
        if (role === 'owner' && actorRole !== 'owner') {
          throw ApiError.forbidden('Only workspace owners can grant the owner role');
        }
        const targetProfile = await userProfileRepo.findById(userId);
        if (!targetProfile) {
          throw ApiError.notFound(`Member with user ID ${userId} not found`);
        }
        const targetRole = await workspaceRepo.getUserRoleInWorkspace(id, userId);
        if (targetRole === 'owner' && actorRole !== 'owner') {
          throw ApiError.forbidden('Only workspace owners can change an owner role');
        }

        let member;
        try {
          member = await workspaceRepo.addMemberGuarded(
            {
              workspaceId: id,
              userId,
              role,
            },
            { actorIsOwner: actorRole === 'owner' }
          );
        } catch (err) {
          translateOwnerGuardError(err);
        }
        await recordWorkspaceAudit({
          workspaceId: id,
          actorProfileId: req.userProfileId,
          action: 'workspace.member_added',
          resourceType: 'workspace_member',
          resourceId: userId,
          metadata: { role },
          ipAddress: req.ip,
          requestId: req.headers['x-request-id'] as string | undefined,
        });

        res.status(201).json({ success: true, member });
      } catch (err) {
        next(err);
      }
    }
  );

  // Update member role
  router.patch(
    '/:id/members/:userId',
    auth,
    requireWorkspaceRole(['owner', 'admin'], workspaceRepo),
    async (req: Request, res: Response, next) => {
      try {
        const id = req.params.id as string;
        const userId = req.params.userId as string;
        const parsed = UpdateMemberRoleSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw ApiError.badRequest('Invalid role payload', parsed.error.flatten());
        }
        const { role } = parsed.data;

        const actorRole = await workspaceRepo.getUserRoleInWorkspace(id, req.userProfileId!);
        const targetRole = await workspaceRepo.getUserRoleInWorkspace(id, userId);
        if (!targetRole) {
          throw ApiError.notFound(`Member with user ID ${userId} not found in this workspace`);
        }
        if ((role === 'owner' || targetRole === 'owner') && actorRole !== 'owner') {
          throw ApiError.forbidden('Only workspace owners can change an owner role');
        }
        let updated;
        try {
          updated = await workspaceRepo.updateMemberRoleGuarded(id, userId, role, {
            actorIsOwner: actorRole === 'owner',
          });
        } catch (err) {
          translateOwnerGuardError(err);
        }
        await recordWorkspaceAudit({
          workspaceId: id,
          actorProfileId: req.userProfileId,
          action: 'workspace.member_role_updated',
          resourceType: 'workspace_member',
          resourceId: userId,
          metadata: { role },
          ipAddress: req.ip,
          requestId: req.headers['x-request-id'] as string | undefined,
        });
        res.json({ success: true, member: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // Remove member from workspace
  router.delete(
    '/:id/members/:userId',
    auth,
    async (req: Request, res: Response, next) => {
      try {
        const id = req.params.id as string;
        const userId = req.params.userId as string;

        // Allow user to leave themselves, or requires admin/owner
        const isSelf = req.userProfileId === userId;
        const targetRole = await workspaceRepo.getUserRoleInWorkspace(id, userId);
        if (!targetRole) {
          throw ApiError.notFound(`Member with user ID ${userId} not found in this workspace`);
        }
        const userRole = req.userProfileId
          ? await workspaceRepo.getUserRoleInWorkspace(id, req.userProfileId)
          : null;
        if (!isSelf) {
          if (!userRole || !['owner', 'admin'].includes(userRole)) {
            throw ApiError.forbidden('Only workspace owners or admins can remove other members');
          }

          // Owners cannot be removed by admins
          if (targetRole === 'owner' && userRole !== 'owner') {
            throw ApiError.forbidden('Only workspace owners can remove an owner');
          }
        }

        try {
          await workspaceRepo.removeMemberGuarded(id, userId, {
            actorIsOwner: isSelf || userRole === 'owner',
          });
        } catch (err) {
          translateOwnerGuardError(err);
        }
        await recordWorkspaceAudit({
          workspaceId: id,
          actorProfileId: req.userProfileId,
          action: 'workspace.member_removed',
          resourceType: 'workspace_member',
          resourceId: userId,
          metadata: { selfRemoval: isSelf },
          ipAddress: req.ip,
          requestId: req.headers['x-request-id'] as string | undefined,
        });
        res.json({ success: true, message: `Member ${userId} removed from workspace ${id}` });
      } catch (err) {
        next(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Workspace GitHub Organizations & Repositories Linking (Phase C Bridge)
  // ---------------------------------------------------------------------------

  // List linked GitHub organizations for this workspace
  router.get('/:id/organizations', auth, async (req: Request, res: Response, next) => {
    try {
      const id = req.params.id as string;
      const workspace = await workspaceRepo.findById(id);
      if (!workspace) {
        throw ApiError.notFound(`Workspace with ID ${id} not found`);
      }

      if (!workspace.is_public) {
        if (!req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
        const role = await workspaceRepo.getUserRoleInWorkspace(id, req.userProfileId);
        if (!role && workspace.owner_id !== req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
      }

      const orgs = await orgRepo.findByWorkspaceId(id);
      res.json({ success: true, count: orgs.length, organizations: orgs });
    } catch (err) {
      next(err);
    }
  });

  // Link a GitHub organization to this workspace
  router.post(
    '/:id/organizations/link',
    auth,
    requireWorkspaceRole(['owner', 'admin'], workspaceRepo),
    async (req: Request, res: Response, next) => {
      try {
        const id = req.params.id as string;
        const parsed = LinkOrgSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw ApiError.badRequest('Invalid organization link payload', parsed.error.flatten());
        }
        const { orgId } = parsed.data;

        const org = await orgRepo.findById(orgId);
        if (!org) {
          throw ApiError.notFound(`Organization with ID ${orgId} not found`);
        }

        // Organization linking requires existing ownership proof. An unlinked
        // organization has no verified workspace owner and must not be claimable
        // by an arbitrary workspace admin (IDOR).
        if (!org.workspace_id) {
          throw ApiError.forbidden('Organization is not linked to a workspace and cannot be claimed');
        }

        // IDOR Defense: If organization is already linked to another workspace,
        // user must have owner or admin rights on that existing workspace.
        if (org.workspace_id !== id) {
          const existingWs = await workspaceRepo.findById(org.workspace_id);
          const existingRole = req.userProfileId ? await workspaceRepo.getUserRoleInWorkspace(org.workspace_id, req.userProfileId) : null;
          if (existingRole !== 'owner' && existingRole !== 'admin' && existingWs?.owner_id !== req.userProfileId) {
            throw ApiError.forbidden('You do not have permission to transfer this organization from its current workspace');
          }
        }

        let linkedOrg;
        try {
          linkedOrg = await orgRepo.linkWorkspace(orgId, id, org.workspace_id ?? null);
        } catch (err) {
          if (err instanceof Error && /removed or changed/i.test(err.message)) {
            throw ApiError.conflict('Organization was updated concurrently. Please refresh and retry.');
          }
          throw err;
        }
        await recordWorkspaceAudit({
          workspaceId: id,
          actorProfileId: req.userProfileId,
          action: 'organization.linked_workspace',
          resourceType: 'organization',
          resourceId: orgId,
          metadata: { orgLogin: linkedOrg.github_account_login },
          ipAddress: req.ip,
          requestId: req.headers['x-request-id'] as string | undefined,
        });
        res.json({ success: true, organization: linkedOrg });
      } catch (err) {
        next(err);
      }
    }
  );

  // List all repositories accessible within this workspace
  router.get('/:id/repositories', auth, async (req: Request, res: Response, next) => {
    try {
      const id = req.params.id as string;
      const workspace = await workspaceRepo.findById(id);
      if (!workspace) {
        throw ApiError.notFound(`Workspace with ID ${id} not found`);
      }

      if (!workspace.is_public) {
        if (!req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
        const role = await workspaceRepo.getUserRoleInWorkspace(id, req.userProfileId);
        if (!role && workspace.owner_id !== req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
      }

      const repos = await repoRepo.listByWorkspaceId(id);
      res.json({ success: true, count: repos.length, repositories: repos });
    } catch (err) {
      next(err);
    }
  });

  // Batched, paginated workflow failure feed scoped to this workspace (eliminates per-repo N+1 requests)
  router.get('/:id/failures', auth, async (req: Request, res: Response, next) => {
    try {
      const id = req.params.id as string;
      const workspace = await workspaceRepo.findById(id);
      if (!workspace) {
        throw ApiError.notFound(`Workspace with ID ${id} not found`);
      }

      if (!workspace.is_public) {
        if (!req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
        const role = await workspaceRepo.getUserRoleInWorkspace(id, req.userProfileId);
        if (!role && workspace.owner_id !== req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this workspace');
        }
      }

      const pagination = parsePaginationQuery(req.query as Record<string, unknown>, 100, 200);
      const [rows, total] = await Promise.all([
        workflowFailureRepo.listByWorkspaceId(id, pagination.limit, pagination.offset),
        workflowFailureRepo.countByWorkspaceId(id),
      ]);

      res.json({
        success: true,
        workspaceId: id,
        count: rows.length,
        failures: rows.map((failure) => ({
          id: failure.id,
          repoId: failure.repo_id,
          repoFullName: failure.repo_full_name,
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
        pagination: buildPaginationMeta(pagination, total),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
