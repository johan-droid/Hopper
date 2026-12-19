/**
 * Active Workspace Bootstrap.
 *
 * Every authenticated developer must land on a usable tenant. Two invariants
 * are enforced here instead of being duplicated (and drifting) across routes:
 *
 *   1. A profile always has at least one workspace it owns.
 *   2. `current_workspace_id` always references a workspace the user can
 *      actually access. A stale or foreign preference is repaired rather than
 *      trusted, so no response ever exposes another tenant's workspace.
 */

import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { UserProfile, Workspace } from '../../db/types.js';

export interface ActiveWorkspaceContext {
  profile: UserProfile;
  workspaces: Workspace[];
  currentWorkspace: Workspace;
}

/**
 * Resolves the caller's active workspace, creating a personal workspace and/or
 * repairing the stored preference when either invariant is broken.
 */
export async function ensureActiveWorkspace(
  workspaceRepo: WorkspaceRepository,
  userProfileRepo: UserProfileRepository,
  profile: UserProfile
): Promise<ActiveWorkspaceContext> {
  let workspaces = await workspaceRepo.listByUserId(profile.id);

  if (workspaces.length === 0) {
    const created = await workspaceRepo.ensurePersonalWorkspace(profile.id, {
      displayName: profile.username || profile.full_name,
    });
    workspaces = [created];
  }

  const currentWorkspace =
    workspaces.find((workspace) => workspace.id === profile.current_workspace_id) ?? workspaces[0];

  if (profile.current_workspace_id !== currentWorkspace.id) {
    profile = await userProfileRepo.updateCurrentWorkspace(profile.id, currentWorkspace.id);
  }

  return { profile, workspaces, currentWorkspace };
}
