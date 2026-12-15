/**
 * Shared Fail-Closed Tenant Authorization Helpers.
 * Centralizes workspace, organization, and repository access verification
 * so routes never fall back to open/unscoped access when workspace links are absent.
 */

import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { Repository, Organization, UserRole } from '../../db/types.js';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function canAccessWorkspace(
  workspaceRepo: WorkspaceRepository,
  workspaceId: string | null | undefined,
  userProfileId: string | undefined,
  options: { allowedRoles?: UserRole[]; allowPublicRead?: boolean } = {}
): Promise<boolean> {
  if (!workspaceId) return false;
  const ws = await workspaceRepo.findById(workspaceId);
  if (!ws) return false;

  if (options.allowPublicRead && ws.is_public && !options.allowedRoles) {
    return true;
  }

  if (!userProfileId) return false;

  if (ws.owner_id === userProfileId) {
    return !options.allowedRoles || options.allowedRoles.includes('owner');
  }

  const role = await workspaceRepo.getUserRoleInWorkspace(workspaceId, userProfileId);
  if (!role) return false;
  if (options.allowedRoles) {
    return options.allowedRoles.includes(role);
  }
  return true;
}

export async function canAccessOrganization(
  workspaceRepo: WorkspaceRepository,
  org: Organization | null | undefined,
  userProfileId: string | undefined,
  options: { allowedRoles?: UserRole[]; allowPublicRead?: boolean } = {}
): Promise<boolean> {
  if (!org || !org.workspace_id) return false;
  return canAccessWorkspace(workspaceRepo, org.workspace_id, userProfileId, options);
}

export async function canAccessRepository(
  workspaceRepo: WorkspaceRepository,
  orgRepo: OrganizationRepository,
  repo: Repository | null | undefined,
  userProfileId: string | undefined,
  options: { allowedRoles?: UserRole[]; allowPublicRead?: boolean } = {}
): Promise<boolean> {
  if (!repo) return false;

  if (repo.workspace_id) {
    return canAccessWorkspace(workspaceRepo, repo.workspace_id, userProfileId, options);
  }

  if (repo.org_id) {
    const org = await orgRepo.findById(repo.org_id);
    return canAccessOrganization(workspaceRepo, org, userProfileId, options);
  }

  return false;
}
