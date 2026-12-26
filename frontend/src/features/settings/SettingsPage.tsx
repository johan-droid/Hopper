import React, { useEffect, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { useSession } from '../auth/useSession';
import { ApiError } from '../../api/client';
import { describeApiFailure } from '../../lib/api-errors';
import {
  useUpdateUserProfileMutation,
  useUpdateWorkspaceMutation,
  useWorkspaceMembersQuery,
} from '../../api/hooks';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  InlineNotice,
  Input,
  PageHeader,
  Skeleton,
} from '../../components/ui/primitives';
import { formatDate } from '../../lib/format';
import { useOnboarding } from '../onboarding/OnboardingProvider';
import { GUIDANCE_IDS } from '../onboarding/tourDefinitions';
import { useUiStore } from '../../store/useAppStore';
import { THEME_OPTIONS, useResolvedTheme } from '../../lib/theme';
import { Compass, HelpCircle, Monitor, Moon, Sun } from 'lucide-react';
import { MotionStaggerGroup, MotionStaggerItem } from '../../components/ui/motion';

const SettingsPage: React.FC = () => {
  const { profile, workspace, workspaceId, loading } = useWorkspace();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const { startTour, setHelpOpen, getRecord, autoTipsDisabled, toggleAutoTips } = useOnboarding();
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const resolvedTheme = useResolvedTheme();
  const workspaceTourRecord = getRecord(GUIDANCE_IDS.workspaceTour);
  const membersQuery = useWorkspaceMembersQuery(workspaceId);
  const updateProfileMutation = useUpdateUserProfileMutation();
  const updateWorkspaceMutation = useUpdateWorkspaceMutation();

  const profileStatusId = useId();
  const workspaceStatusId = useId();

  // Profile form state
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [bio, setBio] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);

  // Workspace form state
  const [wsName, setWsName] = useState('');
  const [wsDesc, setWsDesc] = useState('');
  const [wsPublic, setWsPublic] = useState(false);
  const [wsError, setWsError] = useState<string | null>(null);
  const [wsMessage, setWsMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setUsername(profile.username ?? '');
    setFullName(profile.full_name ?? '');
    setBio(profile.bio ?? '');
  }, [profile]);

  useEffect(() => {
    if (!workspace) return;
    setWsName(workspace.name ?? '');
    setWsDesc(workspace.description ?? '');
    setWsPublic(Boolean(workspace.is_public));
  }, [workspace]);

  const currentMember = membersQuery.data?.members.find((m) => m.user_id === profile?.id);
  const canManageWorkspace =
    Boolean(workspace && profile && workspace.owner_id === profile.id) ||
    currentMember?.role === 'owner' ||
    currentMember?.role === 'admin';

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileError(null);
    setProfileMessage(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setProfileError('Username is required.');
      return;
    }

    try {
      await updateProfileMutation.mutateAsync({
        username: trimmedUsername,
        fullName: fullName.trim() || undefined,
        bio: bio.trim() || undefined,
      });
      setProfileMessage('Profile saved to database.');
    } catch (caught) {
      setProfileError(describeApiFailure(caught, 'Could not save profile.'));
    }
  };

  const handleSaveWorkspace = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!workspaceId || !canManageWorkspace) return;
    setWsError(null);
    setWsMessage(null);

    const trimmedName = wsName.trim();
    if (trimmedName.length < 2) {
      setWsError('Workspace name must be at least 2 characters.');
      return;
    }

    try {
      await updateWorkspaceMutation.mutateAsync({
        workspaceId,
        name: trimmedName,
        description: wsDesc.trim() || null,
        isPublic: wsPublic,
      });
      setWsMessage('Workspace settings updated.');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setWsError(
          'Workspace settings changed concurrently. Settings refreshed; review the latest values and save again.'
        );
        void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
        void queryClient.invalidateQueries({ queryKey: ['profile'] });
      } else if (caught instanceof ApiError && caught.status === 403) {
        setWsError('Only workspace owners or admins can update workspace settings.');
        void queryClient.invalidateQueries({ queryKey: ['members'] });
      } else {
        setWsError(describeApiFailure(caught, 'Could not update workspace.'));
      }
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage your Hopper user profile and active workspace configuration."
      />

      <MotionStaggerGroup className="grid gap-4 lg:grid-cols-2">
        <MotionStaggerItem className="min-w-0">
        <Card className="h-full">
          <CardHeader
            title="Profile"
            description="Persisted in user_profiles and scoped to your authenticated identity."
          />
          {loading ? (
            <div className="space-y-2 px-5 pb-5">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-8 w-full" />
              ))}
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} noValidate className="space-y-4 px-5 pb-5">
              <dl className="divide-y divide-hairline rounded-md border border-hairline bg-inset/40">
                {[
                  ['Email', user?.email ?? '—'],
                  ['User ID', user?.id ?? '—'],
                  ['Profile created', formatDate(profile?.created_at)],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-4 px-3 py-2 text-xs">
                    <dt className="text-ink-muted">{label}</dt>
                    <dd className="truncate font-mono text-[11px] text-ink-secondary">{value}</dd>
                  </div>
                ))}
              </dl>

              <div>
                <label htmlFor="profile-username" className="mb-1 block text-xs font-medium text-ink">
                  Username <span aria-hidden="true" className="text-danger">*</span>
                </label>
                <Input
                  id="profile-username"
                  name="username"
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={64}
                  value={username}
                  aria-invalid={profileError ? 'true' : 'false'}
                  aria-describedby={profileError ? `${profileStatusId}-err` : undefined}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (profileError) setProfileError(null);
                  }}
                />
              </div>

              <div>
                <label htmlFor="profile-fullname" className="mb-1 block text-xs font-medium text-ink">
                  Full name
                </label>
                <Input
                  id="profile-fullname"
                  name="fullName"
                  autoComplete="name"
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Grace Hopper"
                />
              </div>

              <div>
                <label htmlFor="profile-bio" className="mb-1 block text-xs font-medium text-ink">
                  Role or bio
                </label>
                <textarea
                  id="profile-bio"
                  name="bio"
                  rows={2}
                  maxLength={500}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Platform reliability and CI automation"
                  className="w-full rounded-md border border-hairline bg-inset px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                />
              </div>

              {profileError ? (
                <p id={`${profileStatusId}-err`} role="alert" className="text-xs text-danger">
                  {profileError}
                </p>
              ) : null}
              {profileMessage ? (
                <p role="status" aria-live="polite" className="text-xs text-success">
                  {profileMessage}
                </p>
              ) : null}

              <div className="flex justify-end">
                <Button type="submit" variant="primary" size="sm" loading={updateProfileMutation.isPending}>
                  Save profile
                </Button>
              </div>
            </form>
          )}
        </Card>
        </MotionStaggerItem>

        <MotionStaggerItem className="min-w-0">
        <Card className="h-full">
          <CardHeader
            title="Workspace"
            description="The tenant that scopes every repository and diagnosis query."
            actions={
              workspace ? (
                <Badge tone="neutral">{canManageWorkspace ? 'Editable (Admin)' : 'Read only'}</Badge>
              ) : null
            }
          />
          {loading ? (
            <div className="space-y-2 px-5 pb-5">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-8 w-full" />
              ))}
            </div>
          ) : !workspace ? (
            <div className="px-5 pb-5">
              <InlineNotice tone="neutral" title="No active workspace">
                Select or create a workspace in the sidebar to edit its settings.
              </InlineNotice>
            </div>
          ) : (
            <form onSubmit={handleSaveWorkspace} noValidate className="space-y-4 px-5 pb-5">
              <dl className="divide-y divide-hairline rounded-md border border-hairline bg-inset/40">
                {[
                  ['Workspace ID', workspace.id],
                  ['Workspace type', workspace.type],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-4 px-3 py-2 text-xs">
                    <dt className="text-ink-muted">{label}</dt>
                    <dd className="truncate font-mono text-[11px] text-ink-secondary">{value}</dd>
                  </div>
                ))}
              </dl>

              <div>
                <label htmlFor="workspace-name" className="mb-1 block text-xs font-medium text-ink">
                  Workspace name <span aria-hidden="true" className="text-danger">*</span>
                </label>
                <Input
                  id="workspace-name"
                  name="workspaceName"
                  required
                  minLength={2}
                  maxLength={80}
                  disabled={!canManageWorkspace}
                  value={wsName}
                  aria-invalid={wsError ? 'true' : 'false'}
                  aria-describedby={wsError ? `${workspaceStatusId}-err` : undefined}
                  onChange={(e) => {
                    setWsName(e.target.value);
                    if (wsError) setWsError(null);
                  }}
                />
              </div>

              <div>
                <label htmlFor="workspace-description" className="mb-1 block text-xs font-medium text-ink">
                  Description
                </label>
                <textarea
                  id="workspace-description"
                  name="workspaceDescription"
                  rows={2}
                  maxLength={240}
                  disabled={!canManageWorkspace}
                  value={wsDesc}
                  onChange={(e) => setWsDesc(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-inset px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="workspace-public"
                  checked={wsPublic}
                  disabled={!canManageWorkspace}
                  onChange={(e) => setWsPublic(e.target.checked)}
                  className="h-4 w-4 accent-[rgb(var(--accent))]"
                />
                <label htmlFor="workspace-public" className="text-xs text-ink-secondary">
                  Allow read-only visibility across Hopper users (public demo workspace)
                </label>
              </div>

              {wsError ? (
                <p id={`${workspaceStatusId}-err`} role="alert" className="text-xs text-danger">
                  {wsError}
                </p>
              ) : null}
              {wsMessage ? (
                <p role="status" aria-live="polite" className="text-xs text-success">
                  {wsMessage}
                </p>
              ) : null}

              {canManageWorkspace ? (
                <div className="flex justify-end">
                  <Button type="submit" variant="primary" size="sm" loading={updateWorkspaceMutation.isPending}>
                    Save workspace
                  </Button>
                </div>
              ) : (
                <InlineNotice tone="neutral" title="Admin permission required">
                  Only workspace owners or admins can modify workspace metadata.
                </InlineNotice>
              )}
            </form>
          )}
        </Card>
        </MotionStaggerItem>
      </MotionStaggerGroup>

      <MotionStaggerGroup className="mt-4 grid gap-4">
        <MotionStaggerItem className="min-w-0">
        <Card data-tour="settings-appearance-card">
          <CardHeader
            title="Appearance"
            description="Choose Light, Dark, or System mode across the console and authentication screens."
            actions={
              <Badge tone="neutral">
                {theme === 'system' ? `System (${resolvedTheme})` : theme === 'dark' ? 'Dark' : 'Light'}
              </Badge>
            }
          />
          <div className="grid gap-2 px-5 pb-5 sm:grid-cols-3" role="group" aria-label="Theme preference">
            {THEME_OPTIONS.map((option) => {
              const active = theme === option.value;
              const Icon = option.value === 'light' ? Sun : option.value === 'dark' ? Moon : Monitor;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTheme(option.value)}
                  className={
                    'flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors duration-fast ease-standard ' +
                    (active
                      ? 'border-action bg-action/15 text-ink'
                      : 'border-hairline bg-raised/60 text-ink-secondary hover:border-ink-muted/50 hover:bg-overlay/50')
                  }
                >
                  <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-ink' : 'text-ink-muted'}`} aria-hidden />
                  <div>
                    <p className="text-xs font-medium text-ink">{option.label}</p>
                    <p className="text-[11px] text-ink-muted">{option.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
        </MotionStaggerItem>

        <MotionStaggerItem className="min-w-0">
        <Card data-tour="settings-tour-card">
          <CardHeader
            title="System Tour & Guidance"
            description="Restart the 7-chapter interactive Hopper console tour or adjust contextual tips."
            actions={
              <Badge
                tone={
                  workspaceTourRecord?.lifecycle_status === 'completed'
                    ? 'success'
                    : workspaceTourRecord?.lifecycle_status === 'skipped'
                      ? 'warning'
                      : 'neutral'
                }
              >
                {workspaceTourRecord?.lifecycle_status === 'completed'
                  ? 'Completed'
                  : workspaceTourRecord?.lifecycle_status === 'skipped'
                    ? 'Skipped'
                    : 'Not started'}
              </Badge>
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 pb-5">
            <div className="space-y-2">
              <p className="text-xs text-ink-secondary">
                Walk through workspace switching, repository syncing, failure signatures, AI diagnosis, and settings.
              </p>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-muted">
                <input
                  type="checkbox"
                  checked={autoTipsDisabled}
                  onChange={(e) => toggleAutoTips(e.target.checked)}
                  className="h-4 w-4 accent-[rgb(var(--accent))]"
                />
                <span>Disable automatic feature tips (manual tours stay available)</span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setHelpOpen(true)}
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden />
                Help &amp; onboarding
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="settings-restart-tour"
                onClick={() => startTour(GUIDANCE_IDS.workspaceTour, { isManual: true, startAt: 0 })}
              >
                <Compass className="h-3.5 w-3.5" aria-hidden />
                Restart system tour
              </Button>
            </div>
          </div>
        </Card>
        </MotionStaggerItem>

        <MotionStaggerItem className="min-w-0">
        <InlineNotice tone="neutral" title="Workspace switching">
          Active workspace preferences sync automatically to your user profile via{' '}
          <code className="font-mono">PATCH /api/user/profile/workspace</code> and are re-verified on every session reload.
        </InlineNotice>
        </MotionStaggerItem>
      </MotionStaggerGroup>
    </>
  );
};

export default SettingsPage;
