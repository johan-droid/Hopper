import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  queryKeys,
  useRemoveMemberMutation,
  useUpdateMemberRoleMutation,
  useWorkspaceMembersQuery,
} from '../../api/hooks';
import { ApiError } from '../../api/client';
import { describeApiFailure } from '../../lib/api-errors';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  InlineNotice,
  PageHeader,
  Select,
  Skeleton,
} from '../../components/ui/primitives';
import { NativeModal } from '../../components/ui/NativeModal';
import { formatDate } from '../../lib/format';
import type { WorkspaceMember } from '../../api/schema';
import { Trash2, Users } from 'lucide-react';
import { MotionStaggerGroup, MotionStaggerItem } from '../../components/ui/motion';

type AssignableRole = 'owner' | 'admin' | 'developer' | 'viewer';

const ROLE_TONE: Record<string, 'accent' | 'info' | 'neutral'> = {
  owner: 'accent',
  admin: 'info',
};

const MembersPage: React.FC = () => {
  const { workspaceId, workspace, profile } = useWorkspace();
  const queryClient = useQueryClient();
  const membersQuery = useWorkspaceMembersQuery(workspaceId);
  const updateRoleMutation = useUpdateMemberRoleMutation();
  const removeMemberMutation = useRemoveMemberMutation();

  const members = membersQuery.data?.members ?? [];
  const currentMember = members.find((m) => m.user_id === profile?.id);
  const callerIsOwner =
    Boolean(workspace && profile && workspace.owner_id === profile.id) ||
    currentMember?.role === 'owner';
  const callerCanManage = callerIsOwner || currentMember?.role === 'admin';

  const [pendingRoles, setPendingRoles] = useState<Record<string, AssignableRole>>({});
  const [confirmRemove, setConfirmRemove] = useState<WorkspaceMember | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const handleSaveRole = async (member: WorkspaceMember) => {
    if (!workspaceId) return;
    const targetRole = pendingRoles[member.user_id] ?? (member.role as AssignableRole);
    setActionError(null);
    setActionSuccess(null);
    try {
      await updateRoleMutation.mutateAsync({
        workspaceId,
        userId: member.user_id,
        role: targetRole,
      });
      setActionSuccess(`Updated ${member.username ?? member.user_id} to ${targetRole}.`);
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 403)) {
        // Role state changed concurrently (for example last-owner conflict) or
        // permission was revoked. Refresh member/workspace state immediately.
        void queryClient.invalidateQueries({ queryKey: queryKeys.members(workspaceId) });
        void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
        void queryClient.invalidateQueries({ queryKey: ['profile'] });
        setActionError(
          caught.status === 409
            ? 'That change conflicts with the current workspace owners. Refresh complete: at least one owner must remain.'
            : 'Only workspace owners or admins can change roles. Member state refreshed.'
        );
      } else {
        setActionError(describeApiFailure(caught, 'Failed to update member role.'));
      }
    }
  };

  const handleConfirmRemove = async () => {
    if (!workspaceId || !confirmRemove) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await removeMemberMutation.mutateAsync({
        workspaceId,
        userId: confirmRemove.user_id,
      });
      setActionSuccess(`Removed ${confirmRemove.username ?? confirmRemove.user_id} from workspace.`);
      setConfirmRemove(null);
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 403)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.members(workspaceId) });
        void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
        void queryClient.invalidateQueries({ queryKey: ['profile'] });
        setActionError(
          caught.status === 409
            ? 'This member cannot leave or be removed because the workspace needs at least one owner. Member state refreshed.'
            : 'Only workspace owners or admins can remove members. Member state refreshed.'
        );
      } else {
        setActionError(describeApiFailure(caught, 'Failed to remove member.'));
      }
      setConfirmRemove(null);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Members & Permissions"
        description={
          workspace
            ? `People with access to ${workspace.name}. Role changes are enforced server-side.`
            : 'Workspace membership.'
        }
      />

      {!membersQuery.isLoading && !membersQuery.isError && !callerCanManage ? (
        <div className="mb-4">
          <InlineNotice tone="neutral" title="Read-only membership view">
            Only workspace owners and admins can change roles or remove members. Controls are hidden for your role.
          </InlineNotice>
        </div>
      ) : null}

      {actionError ? (
        <div className="mb-4" role="alert" aria-live="assertive">
          <InlineNotice tone="danger" title="Action blocked">
            {actionError}
          </InlineNotice>
        </div>
      ) : null}
      {actionSuccess ? (
        <div className="mb-4" role="status" aria-live="polite">
          <InlineNotice tone="success" title="Membership updated">
            {actionSuccess}
          </InlineNotice>
        </div>
      ) : null}

      <MotionStaggerGroup>
        <MotionStaggerItem className="min-w-0">
      <Card>
        <CardHeader
          title={`${members.length} ${members.length === 1 ? 'member' : 'members'}`}
          description="Authorization is enforced server-side on every request, not by this list."
        />

        {membersQuery.isError ? (
          <div className="px-5 pb-5">
            <ErrorState
              title="Could not load members"
              message={(membersQuery.error as Error).message}
              onRetry={() => void membersQuery.refetch()}
            />
          </div>
        ) : membersQuery.isLoading ? (
          <div className="space-y-2 px-5 pb-5">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : members.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="No members returned"
            description="The API returned an empty membership list for this workspace."
          />
        ) : (
          <ul className="divide-y divide-hairline">
            {members.map((member) => {
              const isSelf = member.user_id === profile?.id;
              const selectedRole = (pendingRoles[member.user_id] ?? member.role) as AssignableRole;
              const dirty = selectedRole !== member.role;
              const canEditMember = callerCanManage && !(member.role === 'owner' && !callerIsOwner);
              const canRemove =
                (canEditMember && !isSelf) || (isSelf && member.role !== 'owner');

              return (
                <li key={member.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-overlay text-xs font-semibold text-ink-secondary">
                    {(member.full_name ?? member.username ?? member.user_id).slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-ink">
                      {member.full_name ?? member.username ?? 'Member'}
                      {isSelf ? <span className="ml-1.5 text-[11px] text-ink-muted">(you)</span> : null}
                    </p>
                    <p className="truncate font-mono text-[11px] text-ink-muted">{member.user_id}</p>
                  </div>
                  <span className="text-[11px] text-ink-muted">Joined {formatDate(member.created_at)}</span>

                  {canEditMember ? (
                    <div className="flex items-center gap-2">
                      <label className="sr-only" htmlFor={`role-select-${member.user_id}`}>
                        Role for {member.full_name ?? member.username ?? member.user_id}
                      </label>
                      <Select
                        id={`role-select-${member.user_id}`}
                        value={selectedRole}
                        onChange={(e) =>
                          setPendingRoles((prev) => ({
                            ...prev,
                            [member.user_id]: e.target.value as AssignableRole,
                          }))
                        }
                        className="h-7 text-xs"
                      >
                        <option value="viewer">viewer</option>
                        <option value="developer">developer</option>
                        <option value="admin">admin</option>
                        {callerIsOwner ? <option value="owner">owner</option> : null}
                      </Select>
                      {dirty ? (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={updateRoleMutation.isPending}
                          onClick={() => void handleSaveRole(member)}
                        >
                          Save
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <Badge tone={ROLE_TONE[member.role] ?? 'neutral'}>{member.role}</Badge>
                  )}

                  {canRemove ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove ${member.full_name ?? member.username ?? member.user_id}`}
                      onClick={() => setConfirmRemove(member)}
                      className="text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
        </MotionStaggerItem>
      </MotionStaggerGroup>

      <NativeModal
        open={Boolean(confirmRemove)}
        onClose={() => setConfirmRemove(null)}
        title="Remove workspace member?"
        description="This immediately revokes their API access to this workspace's repositories and diagnoses."
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-ink-secondary">
            Member:{' '}
            <span className="font-medium text-ink">
              {confirmRemove?.full_name ?? confirmRemove?.username ?? confirmRemove?.user_id}
            </span>
          </p>
          <div className="flex items-center justify-end gap-2 border-t border-hairline pt-3">
            <Button
              type="button"
              variant="danger"
              size="sm"
              loading={removeMemberMutation.isPending}
              onClick={() => void handleConfirmRemove()}
            >
              Remove member
            </Button>
            <Button type="button" variant="secondary" size="sm" autoFocus onClick={() => setConfirmRemove(null)}>
              Cancel
            </Button>
          </div>
        </div>
      </NativeModal>

      <div className="mt-4">
        <InlineNotice tone="neutral" title="Email invitations">
          Members with existing Hopper user profiles can be managed by user ID via API; outbound email invitations require an email delivery provider and are not enabled on this deployment.
        </InlineNotice>
      </div>
    </>
  );
};

export default MembersPage;
