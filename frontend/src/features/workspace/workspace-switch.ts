export interface WorkspaceSwitchRecoveryInput {
  workspaces: Array<{ id: string }>;
  profileWorkspaceId?: string | null;
  previousWorkspaceId?: string | null;
  attemptedWorkspaceId: string;
}

/**
 * Resolves the canonical active workspace after a rejected switch.
 * Only workspaces returned by the server are eligible.
 */
export function recoverWorkspaceAfterSwitchFailure(
  input: WorkspaceSwitchRecoveryInput
): string | null {
  const ids = new Set(input.workspaces.map((workspace) => workspace.id));
  for (const candidate of [
    input.profileWorkspaceId,
    input.previousWorkspaceId,
    input.workspaces[0]?.id,
  ]) {
    if (candidate && candidate !== input.attemptedWorkspaceId && ids.has(candidate)) {
      return candidate;
    }
  }
  return input.workspaces.find((workspace) => workspace.id !== input.attemptedWorkspaceId)?.id ?? null;
}

/** A workspace is selectable only when the server returned it as the caller's membership. */
export function isVerifiedWorkspaceId(
  workspaceId: string | null | undefined,
  workspaces: Array<{ id: string }>
): boolean {
  return Boolean(workspaceId && workspaces.some((workspace) => workspace.id === workspaceId));
}
