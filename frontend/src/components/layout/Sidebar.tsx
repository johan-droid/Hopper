import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '../../lib/cn';
import { NAV_GROUPS, UTILITY_NAV_GROUPS, ROUTES } from '../../lib/routes';
import { useUiStore } from '../../store/useAppStore';
import { useWorkspace } from '../../features/workspace/WorkspaceProvider';
import {
  useCreateWorkspaceMutation,
  useFeedbackCapabilitiesQuery,
  useGitHubSyncStatusQuery,
  useWorkspaceMembersQuery,
} from '../../api/hooks';
import { Button, IconButton, Input, Spinner, StatusDot } from '../ui/primitives';
import { ClickPulseOverlay, SlidingPillGroup, useClickPulse } from '../ui/MotionPrimitives';
import { NativeModal } from '../ui/NativeModal';
import { MotionDropdown } from '../ui/motion';
import { HopperBadge } from '../../features/marketing/brand';
import { useOnboarding } from '../../features/onboarding/OnboardingProvider';
import { GUIDANCE_IDS } from '../../features/onboarding/tourDefinitions';
import {
  Check,
  ChevronDown,
  Compass,
  Layers,
  MessageSquarePlus,
  PanelLeftClose,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';

interface SidebarNavItemProps {
  to: string;
  end?: boolean;
  label: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  isUtilityGroup: boolean;
  collapsed: boolean;
  onCloseMobile: () => void;
}

const SidebarNavItem: React.FC<SidebarNavItemProps> = ({
  to,
  end,
  label,
  icon: Icon,
  isUtilityGroup,
  collapsed,
  onCloseMobile,
}) => {
  const { pulses, triggerPulse, removePulse } = useClickPulse();

  return (
    <li>
      <NavLink
        to={to}
        end={end}
        data-tour={to === ROUTES.investigations ? 'nav-investigations' : undefined}
        onPointerDown={triggerPulse}
        onClick={onCloseMobile}
        title={collapsed ? label : undefined}
        className={({ isActive }) =>
          cn(
            'hp-press group relative z-10 flex items-center gap-2.5 rounded-md px-2.5 text-xs',
            isUtilityGroup ? 'py-1.5' : 'py-2',
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--hp-accent)]',
            isActive
              ? 'font-semibold text-ink'
              : 'text-ink-secondary hover:bg-overlay/60 hover:text-ink'
          )
        }
      >
        {({ isActive }) => (
          <>
            <ClickPulseOverlay pulses={pulses} onDone={removePulse} />
            <Icon
              className={cn(
                'h-4 w-4 shrink-0 transition-colors duration-fast ease-standard',
                isActive ? 'text-accent' : 'text-ink-muted group-hover:text-ink-secondary'
              )}
              aria-hidden
            />
            <span
              className={cn(
                'truncate whitespace-nowrap transition-[opacity,transform] duration-fast ease-standard',
                collapsed
                  ? 'md:pointer-events-none md:w-0 md:-translate-x-1 md:overflow-hidden md:opacity-0'
                  : 'translate-x-0 opacity-100'
              )}
            >
              {label}
            </span>
          </>
        )}
      </NavLink>
    </li>
  );
};

export const Sidebar: React.FC<{ mobileOpen: boolean; onCloseMobile: () => void }> = ({
  mobileOpen,
  onCloseMobile,
}) => {
  const location = useLocation();
  const collapsed = useUiStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const openFeedbackModal = useUiStore((state) => state.openFeedbackModal);
  const { pulses: wsPulses, triggerPulse: triggerWsPulse, removePulse: removeWsPulse } = useClickPulse();
  const { startTour } = useOnboarding();
  const { workspace, workspaces, setWorkspaceId, loading, profile, switchError } = useWorkspace();
  const capabilitiesQuery = useFeedbackCapabilitiesQuery(true);
  const membersQuery = useWorkspaceMembersQuery(workspace?.id ?? null);
  const syncStatusQuery = useGitHubSyncStatusQuery(workspace?.id ?? null);
  const currentMember = membersQuery.data?.members.find(
    (member) => member.user_id === profile?.id
  );
  const currentRole =
    currentMember?.role ??
    (workspace?.owner_id && profile?.id && workspace.owner_id === profile.id ? 'owner' : null);
  const syncStatus = syncStatusQuery.data?.sync.status;
  const syncLabel =
    syncStatus === 'completed'
      ? 'GitHub synced'
      : syncStatus === 'queued' || syncStatus === 'syncing'
        ? 'GitHub syncing'
        : syncStatus === 'reauth_required'
          ? 'GitHub reconnect needed'
          : syncStatus === 'failed'
            ? 'GitHub sync failed'
            : null;
  const syncTone =
    syncStatus === 'completed'
      ? 'success'
      : syncStatus === 'reauth_required' || syncStatus === 'failed'
        ? 'danger'
        : syncStatus === 'queued' || syncStatus === 'syncing'
          ? 'warning'
          : 'neutral';
  const showAdminTriage =
    capabilitiesQuery.data?.capabilities?.isFeedbackAdmin ||
    capabilitiesQuery.data?.capabilities?.isSecurityReviewer;
  const [isDesktop, setIsDesktop] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState<'organization' | 'personal'>('organization');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [newWsError, setNewWsError] = useState<string | null>(null);
  const [wsNameTouched, setWsNameTouched] = useState(false);
  const workspaceTriggerRef = useRef<HTMLButtonElement>(null);
  const wsNameInputRef = useRef<HTMLInputElement>(null);
  const createWorkspaceMutation = useCreateWorkspaceMutation();

  const validateWorkspaceName = (value: string): string | null => {
    const trimmed = value.trim();
    if (trimmed.length < 2) return 'Workspace name must be at least 2 characters.';
    if (trimmed.length > 80) return 'Workspace name cannot exceed 80 characters.';
    return null;
  };

  const handleCreateWorkspaceSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setWsNameTouched(true);
    const err = validateWorkspaceName(newWsName);
    if (err) {
      setNewWsError(err);
      wsNameInputRef.current?.focus();
      return;
    }
    setNewWsError(null);
    try {
      const res = await createWorkspaceMutation.mutateAsync({
        name: newWsName.trim(),
        type: newWsType,
        description: newWsDesc.trim() || undefined,
        isPublic: false,
      });
      setWorkspaceId(res.workspace.id);
      setNewWsName('');
      setNewWsDesc('');
      setWsNameTouched(false);
      setCreateOpen(false);
    } catch (caught) {
      setNewWsError(caught instanceof Error ? caught.message : 'Could not create workspace.');
    }
  };

  React.useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      {/* Mobile scrim */}
      <div
        className={cn(
          'fixed inset-0 z-layer-scrim bg-scrim/70 backdrop-blur-sm transition-opacity duration-sidebar ease-standard md:hidden',
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
        aria-hidden
        onClick={onCloseMobile}
      />

      <aside
        aria-label="Primary navigation"
        aria-hidden={!isDesktop && !mobileOpen ? true : undefined}
        inert={!isDesktop && !mobileOpen ? true : undefined}
        className={cn(
          'hop-sidebar fixed inset-y-0 left-0 z-layer-modal flex flex-col border-r border-hairline bg-base md:z-layer-shell',
          'transition-[width,transform] duration-sidebar ease-standard md:static md:translate-x-0',
          collapsed ? 'md:w-[72px]' : 'md:w-60',
          'w-64',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div
          className={cn(
            'flex h-16 items-center justify-between gap-2 border-b border-hairline px-3',
            collapsed && 'md:justify-center md:gap-1 md:px-1.5'
          )}
        >
          <NavLink
            to={ROUTES.overview}
            data-tour="hopper-logo"
            className={cn(
              'group flex min-w-0 items-center gap-2.5 rounded-md px-1 py-1 transition-colors duration-fast hover:bg-overlay/60',
              collapsed && 'md:gap-1 md:px-0'
            )}
            onClick={onCloseMobile}
          >
            <span className="hop-brand-tile flex h-9 w-9 shrink-0 items-center justify-center rounded-[4px]">
              <HopperBadge className="h-7 w-7 [image-rendering:pixelated]" />
            </span>
            <span
              className={cn(
                'min-w-0 transition-[opacity,transform] duration-fast ease-standard',
                collapsed && 'md:w-0 md:overflow-hidden md:opacity-0'
              )}
            >
              <span className="block truncate text-[15px] font-semibold leading-tight tracking-display text-ink">
                Hopper
              </span>
              <span className="block truncate font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-muted">
                CI Diagnostics
              </span>
            </span>
          </NavLink>

          <div className="flex items-center gap-1">
            <IconButton
              label="Close navigation"
              size="sm"
              className="md:hidden"
              onClick={onCloseMobile}
            >
              <X className="h-4 w-4" aria-hidden />
            </IconButton>
            <IconButton
              label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              size="sm"
              className="hidden md:inline-flex"
              onClick={toggleSidebar}
            >
              <PanelLeftClose
                className={cn(
                  'h-4 w-4 transition-transform duration-200 [transition-timing-function:var(--ease-spring)]',
                  collapsed && 'rotate-180'
                )}
                aria-hidden
              />
            </IconButton>
          </div>
        </div>

        <div className="border-b border-hairline px-3 py-3" data-tour="workspace-selector">
          <span
            className={cn(
              'mb-1.5 block text-[11px] font-medium text-ink-muted transition-opacity duration-fast ease-standard',
              collapsed && 'md:h-0 md:mb-0 md:overflow-hidden md:opacity-0'
            )}
          >
            Active workspace
          </span>
          {loading ? (
            <div className="flex items-center gap-2 px-1 py-1 text-xs text-ink-muted">
              <Spinner />
              <span
                className={cn(
                  'whitespace-nowrap transition-[opacity,transform] duration-fast ease-standard',
                  collapsed && 'md:w-0 md:overflow-hidden md:opacity-0'
                )}
              >
                Loading…
              </span>
            </div>
          ) : (
            <div className="relative">
              <button
                ref={workspaceTriggerRef}
                id="workspace-selector"
                type="button"
                aria-haspopup="listbox"
                aria-expanded={workspaceMenuOpen}
                aria-label={`Active workspace: ${workspace?.name ?? 'none selected'}${currentRole ? ` ${currentRole}` : ''}`}
                title={collapsed ? workspace?.name ?? 'Select workspace' : undefined}
                onPointerDown={triggerWsPulse}
                onClick={() => setWorkspaceMenuOpen((open) => !open)}
                className={cn(
                  'hp-press flex w-full items-center justify-between gap-2 rounded-md border border-hairline bg-inset px-2 py-1.5 text-left text-xs text-ink',
                  'hover:border-ink-muted/50 hover:bg-overlay/60',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--hp-accent)]',
                  collapsed && 'md:justify-center md:px-0'
                )}
              >
                <ClickPulseOverlay pulses={wsPulses} onDone={removeWsPulse} />
                <span className="flex min-w-0 items-center gap-2">
                  <Layers className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                  <span
                    className={cn(
                      'truncate font-medium transition-[opacity,transform] duration-fast ease-standard',
                      collapsed && 'md:w-0 md:overflow-hidden md:opacity-0'
                    )}
                  >
                    {workspace?.name ?? 'No workspace'}
                  </span>
                  {currentRole ? (
                    <>
                      {' '}
                      <span
                      data-testid="workspace-role"
                      className={cn(
                        'shrink-0 rounded-sm border border-hairline bg-overlay px-1 py-0.5 text-[10px] font-medium capitalize text-ink-secondary',
                        collapsed && 'md:hidden'
                      )}
                    >
                      {currentRole}
                    </span>
                    </>
                  ) : null}
                  {syncLabel ? (
                    <StatusDot
                      tone={syncTone}
                      pulse={syncStatus === 'queued' || syncStatus === 'syncing'}
                    />
                  ) : null}
                </span>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-fast ease-standard',
                    workspaceMenuOpen && 'rotate-180',
                    collapsed && 'md:hidden'
                  )}
                  aria-hidden
                />
              </button>

              <MotionDropdown
                open={workspaceMenuOpen}
                onClose={() => setWorkspaceMenuOpen(false)}
                triggerRef={workspaceTriggerRef}
                origin="top-left"
                role="listbox"
                ariaLabel="Workspaces"
                className="w-60 py-1"
              >
                <div className="border-b border-hairline px-3 pb-1.5 pt-1 text-[10px] font-medium text-ink-muted">
                  Switch workspace
                </div>
                {workspaces.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-ink-muted">No workspace available</div>
                ) : (
                  workspaces.map((item) => {
                    const selected = item.id === workspace?.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          setWorkspaceId(item.id);
                          setWorkspaceMenuOpen(false);
                          workspaceTriggerRef.current?.focus();
                        }}
                        className={cn(
                          'hp-row-press flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs',
                          selected
                            ? 'bg-accent/10 font-medium text-ink'
                            : 'text-ink-secondary hover:bg-overlay hover:text-ink'
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        <span className="rounded-sm border border-hairline px-1 py-0.5 text-[10px] text-ink-muted">
                          {item.type}
                        </span>
                        {selected ? (
                          <Check className="hp-icon-pop h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                        ) : null}
                      </button>
                    );
                  })
                )}
                <div className="mt-1 border-t border-hairline pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      setNewWsError(null);
                      setWsNameTouched(false);
                      setCreateOpen(true);
                    }}
                    className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-accent transition-colors duration-instant hover:bg-overlay"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>New workspace</span>
                  </button>
                </div>
              </MotionDropdown>
            </div>
          )}

          <NativeModal
            open={createOpen}
            onClose={() => setCreateOpen(false)}
            title="Create workspace"
            description="Scope repositories, failure intelligence, and team permissions to a separate tenant."
          >
            <form onSubmit={handleCreateWorkspaceSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="create-workspace-name" className="mb-1 block text-xs font-medium text-ink">
                  Workspace name <span aria-hidden="true" className="text-danger">*</span>
                </label>
                <Input
                  ref={wsNameInputRef}
                  id="create-workspace-name"
                  name="name"
                  required
                  minLength={2}
                  maxLength={80}
                  autoFocus
                  value={newWsName}
                  aria-invalid={newWsError ? 'true' : 'false'}
                  aria-describedby={newWsError ? 'create-workspace-error' : undefined}
                  onChange={(e) => {
                    setNewWsName(e.target.value);
                    if (newWsError) setNewWsError(validateWorkspaceName(e.target.value));
                  }}
                  onBlur={() => {
                    if (wsNameTouched || newWsName.length > 0) {
                      setWsNameTouched(true);
                      setNewWsError(validateWorkspaceName(newWsName));
                    }
                  }}
                  placeholder="Platform Engineering"
                />
                {newWsError ? (
                  <p id="create-workspace-error" role="status" className="mt-1 text-xs text-danger">
                    {newWsError}
                  </p>
                ) : null}
              </div>

              <fieldset className="space-y-1.5">
                <legend className="text-xs font-medium text-ink">Workspace type</legend>
                <div className="flex gap-4">
                  {(['organization', 'personal'] as const).map((option) => (
                    <label key={option} className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
                      <input
                        type="radio"
                        name="workspaceType"
                        value={option}
                        checked={newWsType === option}
                        onChange={() => setNewWsType(option)}
                        className="accent-[rgb(var(--accent))]"
                      />
                      <span className="capitalize">{option}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div>
                <label htmlFor="create-workspace-desc" className="mb-1 block text-xs font-medium text-ink">
                  Description <span className="font-normal text-ink-muted">(optional)</span>
                </label>
                <Input
                  id="create-workspace-desc"
                  name="description"
                  maxLength={240}
                  value={newWsDesc}
                  onChange={(e) => setNewWsDesc(e.target.value)}
                  placeholder="Core API and CI infrastructure diagnostics"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-hairline pt-3">
                <Button type="button" variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" loading={createWorkspaceMutation.isPending}>
                  Create workspace
                </Button>
              </div>
            </form>
          </NativeModal>
          {workspace ? (
            <p
              className={cn(
                'mt-1.5 truncate px-1 text-[11px] text-ink-muted transition-opacity duration-fast ease-standard',
                collapsed && 'md:mt-0 md:h-0 md:overflow-hidden md:opacity-0'
              )}
            >
              {workspace.type}
              {currentRole ? (
                <>
                  {' · '}
                  <span data-testid="workspace-role-label">{currentRole}</span>
                </>
              ) : null}
              {syncLabel ? (
                <>
                  {' · '}
                  <span data-testid="workspace-sync-status">{syncLabel}</span>
                </>
              ) : null}
            </p>
          ) : null}
          {switchError ? (
            <p
              role="status"
              aria-live="polite"
              className={cn(
                'mt-1 px-1 text-[11px] leading-snug text-danger',
                collapsed && 'md:hidden'
              )}
            >
              {switchError}
            </p>
          ) : null}
        </div>

        <nav aria-label="Primary" data-tour="sidebar-nav" className="flex-1 overflow-y-auto px-2 py-3">
          <SlidingPillGroup
            activeKey={`${location.pathname}-${collapsed ? 'c' : 'e'}`}
            activeSelector='[aria-current="page"]'
            orientation="vertical"
            pillClassName="bg-[var(--hp-accent-soft)]"
          >
          {[...NAV_GROUPS, ...UTILITY_NAV_GROUPS].map((group) => {
            const isUtilityGroup = group.label === 'Manage';
            return (
            <div
              key={group.label}
              className={cn(
                isUtilityGroup ? 'mt-4 border-t border-hairline pt-3' : 'mb-5'
              )}
              data-nav-group={isUtilityGroup ? 'utility' : 'primary'}
            >
              {/* Section label doubles as a rule so groups separate structurally. */}
              <div
                className={cn(
                  'mb-1.5 flex items-center gap-2 px-2 transition-opacity duration-fast ease-standard',
                  collapsed && 'md:h-0 md:mb-0 md:overflow-hidden md:opacity-0'
                )}
              >
                <span aria-hidden className="inline-block h-1.5 w-1.5 shrink-0 rounded-sm bg-accent" />
                <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-muted">
                  {group.label}
                </span>
                <span aria-hidden className="hop-field-rule h-px flex-1 opacity-70" />
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <SidebarNavItem
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    label={item.label}
                    icon={item.icon}
                    isUtilityGroup={isUtilityGroup}
                    collapsed={collapsed}
                    onCloseMobile={onCloseMobile}
                  />
                ))}
              </ul>
            </div>
            );
          })}
          </SlidingPillGroup>
        </nav>

        <div className="space-y-1 border-t border-hairline px-2 py-2">
          <button
            type="button"
            data-testid="sidebar-guided-tour"
            title={collapsed ? 'Guided Tour' : undefined}
            onClick={() => {
              onCloseMobile();
              startTour(GUIDANCE_IDS.workspaceTour, { isManual: true, startAt: 0 });
            }}
            className="hp-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-secondary transition-colors hover:bg-overlay/60 hover:text-ink"
          >
            <Compass className="h-4 w-4 shrink-0 text-accent" aria-hidden />
            <span className={cn('truncate', collapsed && 'md:sr-only')}>Guided Tour</span>
          </button>

          <button
            type="button"
            title={collapsed ? 'Send Feedback' : undefined}
            onClick={() => {
              onCloseMobile();
              openFeedbackModal('bug_report');
            }}
            className="hp-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-ink-secondary transition-colors hover:bg-overlay/60 hover:text-ink"
          >
            <MessageSquarePlus className="h-4 w-4 shrink-0 text-accent" aria-hidden />
            <span className={cn('truncate', collapsed && 'md:sr-only')}>Send Feedback</span>
          </button>

          {showAdminTriage ? (
            <NavLink
              to={ROUTES.adminFeedback}
              onClick={onCloseMobile}
              className={({ isActive }) =>
                cn(
                  'hp-press flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs transition-colors',
                  isActive
                    ? 'hop-nav-active font-semibold text-ink'
                    : 'text-ink-secondary hover:bg-overlay/60 hover:text-ink'
                )
              }
            >
              <ShieldAlert className="h-4 w-4 shrink-0 text-warning" aria-hidden />
              <span className={cn('truncate', collapsed && 'md:sr-only')}>Admin Triage</span>
            </NavLink>
          ) : null}
        </div>

        <div
          className={cn(
            'flex items-center justify-between border-t border-hairline px-3 py-2.5 text-[11px] text-ink-faint',
            collapsed && 'md:sr-only'
          )}
        >
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent" />
            Hopper
          </span>
          <span className="rounded-sm border border-hairline bg-overlay/60 px-1.5 py-0.5 font-mono text-[11px] text-ink-muted">
            ⌘K
          </span>
        </div>
      </aside>
    </>
  );
};

/** Dark/light/system theme application. */
export function useThemeApplication(): void {
  const theme = useUiStore((state) => state.theme);

  useEffect(() => {
    try {
      localStorage.removeItem('hopper_auth_theme');
    } catch {
      // Ignore storage errors
    }
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
      root.classList.toggle('dark', resolved === 'dark');
      root.classList.toggle('light', resolved === 'light');
      root.dataset.theme = resolved;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}
