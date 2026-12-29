'use client';

import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Command,
  Compass,
  HelpCircle,
  Layers,
  LogOut,
  Menu,
  MessageSquarePlus,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sun,
  User,
  X,
} from 'lucide-react';
import { cn } from '../../lib/cn';
import { NAV_GROUPS, UTILITY_NAV_GROUPS, ROUTES } from '../../lib/routes';
import { useUiStore } from '../../store/useAppStore';
import { useWorkspace } from '../../features/workspace/WorkspaceProvider';
import { signOut, useSession } from '../../features/auth/useSession';
import {
  classifySyncError,
  useCreateWorkspaceMutation,
  useFeedbackCapabilitiesQuery,
  useGitHubSyncStatusQuery,
  useHealthQuery,
  useSyncGitHubMutation,
  useWorkspaceMembersQuery,
} from '../../api/hooks';
import { Button, GithubIcon, IconButton, Input, Kbd, Spinner, StatusDot } from '../ui/primitives';
import { ClickPulseOverlay, useClickPulse } from '../ui/MotionPrimitives';
import { NativeModal } from '../ui/NativeModal';
import { MotionDropdown, useReducedMotion } from '../ui/motion';
import { Tooltip, useToast } from '../ui/feedback';
import { HopperBadge } from '../../features/marketing/brand';
import { useOnboarding } from '../../features/onboarding/OnboardingProvider';
import { GUIDANCE_IDS } from '../../features/onboarding/tourDefinitions';
import { THEME_OPTIONS, useResolvedTheme } from '../../lib/theme';
import { NotificationsMenu } from '../../features/feedback/NotificationsMenu';

const PRIMARY_ITEMS = [
  { to: ROUTES.overview, label: 'Overview', shortLabel: 'Overview', srPrefix: '', srSuffix: '', end: true },
  { to: ROUTES.investigations, label: 'Investigations', shortLabel: 'Investigations', srPrefix: '', srSuffix: '', end: false },
  { to: ROUTES.repositories, label: 'Repositories', shortLabel: 'Repositories', srPrefix: '', srSuffix: '', end: false },
  { to: ROUTES.trends, label: 'Reliability', shortLabel: 'Reliability', srPrefix: '', srSuffix: '', end: false },
  { to: ROUTES.activity, label: 'Pipeline Activity', shortLabel: 'Activity', srPrefix: 'Pipeline ', srSuffix: '', end: false },
  { to: ROUTES.diagnoses, label: 'Diagnosis History', shortLabel: 'Diagnosis', srPrefix: '', srSuffix: ' History', end: false },
] as const;

export const TopNavigation: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const reduced = useReducedMotion();
  const { user, isAuthenticated } = useSession();
  const { workspace, workspaceId, workspaces, setWorkspaceId, loading, profile, switchError } =
    useWorkspace();
  const { setHelpOpen, startTour } = useOnboarding();
  const setCommandPaletteOpen = useUiStore((state) => state.setCommandPaletteOpen);
  const openFeedbackModal = useUiStore((state) => state.openFeedbackModal);
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const resolvedTheme = useResolvedTheme();

  const { data: health, isLoading: healthLoading, isError: healthError } = useHealthQuery();
  const capabilitiesQuery = useFeedbackCapabilitiesQuery(true);
  const membersQuery = useWorkspaceMembersQuery(workspace?.id ?? null);
  const syncStatusQuery = useGitHubSyncStatusQuery(workspace?.id ?? null);
  const syncMutation = useSyncGitHubMutation(workspaceId);
  const createWorkspaceMutation = useCreateWorkspaceMutation();

  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [manageMenuOpen, setManageMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState<'organization' | 'personal'>('organization');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [newWsError, setNewWsError] = useState<string | null>(null);
  const [wsNameTouched, setWsNameTouched] = useState(false);

  const headerRef = useRef<HTMLElement>(null);
  const workspaceTriggerRef = useRef<HTMLButtonElement>(null);
  const manageTriggerRef = useRef<HTMLButtonElement>(null);
  const userMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const themeMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const wsNameInputRef = useRef<HTMLInputElement>(null);
  const { pulses: cmdPulses, triggerPulse: triggerCmdPulse, removePulse: removeCmdPulse } =
    useClickPulse();

  const currentMember = membersQuery.data?.members.find((m) => m.user_id === profile?.id);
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

  const healthy = health?.status === 'healthy';
  const apiStatusTone = healthLoading ? 'neutral' : healthError ? 'danger' : healthy ? 'success' : 'warning';
  const apiStatusLabel = healthLoading
    ? 'Checking API'
    : healthError
      ? 'API unreachable'
      : healthy
        ? 'All systems operational'
        : 'Degraded';

  const showAdminTriage =
    capabilitiesQuery.data?.capabilities?.isFeedbackAdmin ||
    capabilitiesQuery.data?.capabilities?.isSecurityReviewer;

  const utilityActive =
    UTILITY_NAV_GROUPS.flatMap((g) => g.items).some(
      (item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
    ) ||
    location.pathname.startsWith('/app/settings') ||
    location.pathname.startsWith('/admin/feedback');

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileMenuOpen(false);
        mobileMenuTriggerRef.current?.focus();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [mobileMenuOpen]);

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

  const handleSyncGitHub = () => {
    syncMutation.mutate(undefined, {
      onSuccess: () => {
        toast.push({
          tone: 'neutral',
          title: 'GitHub sync queued',
          description: 'Repository discovery is running in the background.',
        });
      },
      onError: (err) => {
        const classified = classifySyncError(err);
        toast.push({
          tone: 'danger',
          title: classified.kind === 'reauth_required' ? 'Reconnect GitHub to sync' : 'GitHub Sync Failed',
          description:
            classified.kind === 'reauth_required'
              ? 'Your GitHub authorization expired or was revoked. Sign in again to reconnect.'
              : classified.message,
        });
      },
    });
  };

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    const result = await signOut();
    navigate(result.serverRevoked ? ROUTES.landing : ROUTES.login, { replace: true });
  };

  return (
    <header
      ref={headerRef}
      className="hop-topbar sticky top-0 z-layer-shell border-b border-hairline backdrop-blur-xl"
    >
      <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-1.5 px-3 sm:gap-2 sm:px-4 md:px-6 xl:gap-3 xl:px-8">
        {/* Left: Brand + Workspace switcher */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2 lg:flex-none">
          <NavLink
            to={ROUTES.overview}
            data-tour="hopper-logo"
            className="flex shrink-0 items-center gap-2 rounded-md px-1 py-1 transition-colors hover:bg-overlay/60"
            aria-label="Hopper Overview"
          >
            <span className="hop-brand-tile flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px]">
              <HopperBadge className="h-5 w-5 [image-rendering:pixelated]" />
            </span>
            <span className="hidden text-[14px] font-semibold tracking-display text-ink xl:inline">
              Hopper
            </span>
          </NavLink>

          <span aria-hidden className="hidden h-4 w-px bg-hairline xl:inline-block" />

          <div className="relative min-w-0" data-tour="workspace-selector">
            {loading ? (
              <div className="flex items-center gap-1.5 px-2 py-1 text-xs text-ink-muted">
                <Spinner />
                <span className="hidden sm:inline">Loading…</span>
              </div>
            ) : (
              <button
                ref={workspaceTriggerRef}
                id="workspace-selector"
                type="button"
                aria-haspopup="listbox"
                aria-expanded={workspaceMenuOpen}
                aria-label={`Active workspace: ${workspace?.name ?? 'none selected'}${currentRole ? ` ${currentRole}` : ''}`}
                onClick={() => setWorkspaceMenuOpen((open) => !open)}
                className="hp-press flex h-8 w-full max-w-[160px] items-center gap-1.5 rounded-md border border-transparent px-1.5 text-xs text-ink hover:border-hairline hover:bg-overlay/60 sm:px-2 lg:max-w-[150px] xl:max-w-[200px]"
              >
                <Layers className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
                <span className="truncate font-medium">{workspace?.name ?? 'Workspace'}</span>
                {currentRole ? (
                  <span
                    data-testid="workspace-role"
                    className="sr-only"
                  >
                    {currentRole}
                  </span>
                ) : null}
                {syncLabel ? (
                  <>
                    <StatusDot
                      tone={syncTone}
                      pulse={syncStatus === 'queued' || syncStatus === 'syncing'}
                    />
                    <span data-testid="workspace-sync-status" className="sr-only">
                      {syncLabel}
                    </span>
                  </>
                ) : null}
                <ChevronDown
                  className={cn(
                    'h-3 w-3 shrink-0 text-ink-muted transition-transform duration-fast',
                    workspaceMenuOpen && 'rotate-180'
                  )}
                  aria-hidden
                />
              </button>
            )}

            <MotionDropdown
              open={workspaceMenuOpen}
              onClose={() => setWorkspaceMenuOpen(false)}
              triggerRef={workspaceTriggerRef}
              origin="top-left"
              role="listbox"
              ariaLabel="Workspaces"
              className="w-64 py-1"
            >
              <div className="border-b border-hairline px-3 pb-1.5 pt-1">
                <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                  Switch workspace
                </p>
                {workspace && (currentRole || syncLabel) ? (
                  <p className="mt-0.5 text-[11px] text-ink-secondary">
                    <span className="capitalize">{workspace.type}</span>
                    {currentRole ? ` · ${currentRole}` : ''}
                    {syncLabel ? ` · ${syncLabel}` : ''}
                  </p>
                ) : null}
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
                      {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden /> : null}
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
                  className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-accent hover:bg-overlay"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>New workspace</span>
                </button>
              </div>
              {switchError ? (
                <p role="status" aria-live="polite" className="border-t border-hairline px-3 py-1.5 text-[11px] text-danger">
                  {switchError}
                </p>
              ) : null}
            </MotionDropdown>
          </div>
        </div>

        {/* Primary Horizontal Navigation (lg+) */}
        <nav
          aria-label="Primary"
          data-tour="sidebar-nav"
          className="hidden h-full shrink-0 items-center gap-0.5 lg:flex xl:gap-1"
        >
          {PRIMARY_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={item.label}
              data-tour={item.to === ROUTES.investigations ? 'nav-investigations' : undefined}
              className={({ isActive }) =>
                cn(
                  'relative flex h-full shrink-0 items-center whitespace-nowrap px-2 text-[13px] transition-colors duration-fast xl:px-2.5',
                  isActive ? 'font-medium text-ink' : 'text-ink-secondary hover:text-ink'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span>
                    {item.srPrefix ? <span className="sr-only">{item.srPrefix}</span> : null}
                    {item.shortLabel}
                    {item.srSuffix ? <span className="sr-only">{item.srSuffix}</span> : null}
                  </span>
                  {isActive ? (
                    <motion.span
                      layoutId="top-nav-active-indicator"
                      data-sliding-pill=""
                      transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-accent"
                      aria-hidden
                    />
                  ) : null}
                </>
              )}
            </NavLink>
          ))}

          {/* Manage dropdown for utility destinations */}
          <div className="relative h-full">
            <button
              ref={manageTriggerRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={manageMenuOpen}
              onClick={() => setManageMenuOpen((open) => !open)}
              className={cn(
                'relative flex h-full shrink-0 items-center gap-1 whitespace-nowrap px-2 text-[13px] transition-colors duration-fast xl:px-2.5',
                utilityActive ? 'font-medium text-ink' : 'text-ink-secondary hover:text-ink'
              )}
            >
              <span>Manage</span>
              <ChevronDown
                className={cn(
                  'h-3 w-3 text-ink-muted transition-transform duration-fast',
                  manageMenuOpen && 'rotate-180'
                )}
                aria-hidden
              />
              {utilityActive ? (
                <motion.span
                  layoutId="top-nav-active-indicator"
                  data-sliding-pill=""
                  transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38 }}
                  className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-accent"
                  aria-hidden
                />
              ) : null}
            </button>

            <MotionDropdown
              open={manageMenuOpen}
              onClose={() => setManageMenuOpen(false)}
              triggerRef={manageTriggerRef}
              origin="top-left"
              role="menu"
              ariaLabel="Manage workspace"
              className="w-56 py-1"
            >
              {UTILITY_NAV_GROUPS.flatMap((group) => group.items).map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    role="menuitem"
                    onClick={() => setManageMenuOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'hp-row-press flex w-full items-center gap-2.5 px-3 py-2 text-xs transition-colors',
                        isActive
                          ? 'bg-accent/10 font-medium text-ink'
                          : 'text-ink-secondary hover:bg-overlay hover:text-ink'
                      )
                    }
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}

              <div className="mt-1 border-t border-hairline pt-1">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="sidebar-guided-tour"
                  onClick={() => {
                    setManageMenuOpen(false);
                    startTour(GUIDANCE_IDS.workspaceTour, { isManual: true, startAt: 0 });
                  }}
                  className="hp-row-press flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                >
                  <Compass className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
                  <span>Guided Tour</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setManageMenuOpen(false);
                    openFeedbackModal('bug_report');
                  }}
                  className="hp-row-press flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
                  <span>Send Feedback</span>
                </button>
                {showAdminTriage ? (
                  <NavLink
                    to={ROUTES.adminFeedback}
                    role="menuitem"
                    onClick={() => setManageMenuOpen(false)}
                    className="hp-row-press flex w-full items-center gap-2.5 px-3 py-2 text-xs text-warning hover:bg-overlay"
                  >
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>Admin Triage</span>
                  </NavLink>
                ) : null}
              </div>
            </MotionDropdown>
          </div>
        </nav>

        <div className="hidden lg:block lg:flex-1" />

        {/* Right utility cluster */}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
          <button
            type="button"
            data-tour="command-palette-button"
            onPointerDown={triggerCmdPulse}
            onClick={() => setCommandPaletteOpen(true)}
            className="hp-press flex h-8 items-center gap-2 rounded-md border border-hairline bg-raised/70 px-2.5 text-xs text-ink-muted hover:border-ink-muted/50 hover:bg-overlay hover:text-ink"
          >
            <ClickPulseOverlay pulses={cmdPulses} onDone={removeCmdPulse} />
            <Search className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">Open command palette</span>
            <span className="hidden xl:inline">Search…</span>
            <span className="hidden items-center gap-0.5 xl:flex">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>

          <Tooltip label={apiStatusLabel}>
            <div
              role="status"
              aria-label={apiStatusLabel}
              className="hidden h-8 items-center justify-center rounded-md px-1.5 xl:flex"
            >
              <StatusDot tone={apiStatusTone} pulse={healthLoading} />
            </div>
          </Tooltip>

          <div className="relative hidden sm:block">
            <Tooltip label={`Theme: ${theme === 'system' ? `System (${resolvedTheme})` : theme}`}>
              <IconButton
                ref={themeMenuTriggerRef}
                label="Change theme"
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                onClick={() => setThemeMenuOpen((open) => !open)}
              >
                {theme === 'system' ? (
                  <Monitor key="system" className="hp-icon-pop h-4 w-4" aria-hidden />
                ) : resolvedTheme === 'dark' ? (
                  <Moon key="dark" className="hp-icon-pop h-4 w-4" aria-hidden />
                ) : (
                  <Sun key="light" className="hp-icon-pop h-4 w-4" aria-hidden />
                )}
              </IconButton>
            </Tooltip>
            <MotionDropdown
              open={themeMenuOpen}
              onClose={() => setThemeMenuOpen(false)}
              triggerRef={themeMenuTriggerRef}
              origin="top-right"
              role="menu"
              ariaLabel="Theme preference"
              className="w-44 overflow-hidden py-1"
            >
              {THEME_OPTIONS.map((option) => {
                const active = theme === option.value;
                const Icon = option.value === 'light' ? Sun : option.value === 'dark' ? Moon : Monitor;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      setTheme(option.value);
                      setThemeMenuOpen(false);
                    }}
                    className="hp-row-press flex w-full items-center justify-between px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                      <span>{option.label}</span>
                    </span>
                    {active ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> : null}
                  </button>
                );
              })}
            </MotionDropdown>
          </div>

          <Tooltip label="Help & Guided Onboarding">
            <IconButton
              label="Help and onboarding"
              data-tour="help-button"
              className="hidden xl:inline-flex"
              onClick={() => setHelpOpen(true)}
            >
              <HelpCircle className="h-4 w-4" aria-hidden />
            </IconButton>
          </Tooltip>

          <div data-tour="notifications-menu" className="relative">
            <NotificationsMenu enabled={isAuthenticated} />
          </div>

          {isAuthenticated ? (
            <div className="relative" data-tour="user-menu">
              <button
                ref={userMenuTriggerRef}
                type="button"
                onClick={() => setUserMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                aria-label="Account menu"
                className="hp-press flex h-8 items-center gap-1.5 rounded-md border border-transparent px-1.5 text-xs text-ink-secondary hover:border-hairline hover:bg-overlay/60 hover:text-ink"
              >
                {user?.avatar_url || user?.avatarUrl ? (
                  <img
                    src={user.avatar_url || user.avatarUrl}
                    alt={user.login || 'User'}
                    width={22}
                    height={22}
                    loading="lazy"
                    decoding="async"
                    className="h-[22px] w-[22px] rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
                    {((user?.login || user?.email || 'U')[0]).toUpperCase()}
                  </span>
                )}
                <ChevronDown className="hidden h-3 w-3 text-ink-muted xl:inline" aria-hidden />
              </button>

              <MotionDropdown
                open={userMenuOpen}
                onClose={() => setUserMenuOpen(false)}
                triggerRef={userMenuTriggerRef}
                origin="top-right"
                role="menu"
                ariaLabel="Account menu"
                className="w-60 overflow-hidden py-1"
              >
                <div className="border-b border-hairline px-3 py-2">
                  <p className="truncate text-xs font-medium text-ink">
                    {user?.name || user?.login || user?.email}
                  </p>
                  <p className="truncate text-xs text-ink-muted">
                    {user?.email || (user?.login ? `@${user.login}` : '')}
                  </p>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-accent">
                    <GithubIcon className="h-3 w-3" />
                    <span>Authenticated via GitHub</span>
                  </div>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                  onClick={() => {
                    setUserMenuOpen(false);
                    void handleSyncGitHub();
                  }}
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', syncMutation.isPending && 'motion-safe:animate-spin')} />
                  Sync GitHub Resources
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                  onClick={() => {
                    setUserMenuOpen(false);
                    navigate(ROUTES.settings);
                  }}
                >
                  <User className="h-3.5 w-3.5" aria-hidden />
                  Profile settings
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setCommandPaletteOpen(true);
                  }}
                >
                  <Command className="h-3.5 w-3.5" aria-hidden />
                  Command palette
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                  onClick={() => {
                    setUserMenuOpen(false);
                    startTour(GUIDANCE_IDS.workspaceTour, { isManual: true, startAt: 0 });
                  }}
                >
                  <Compass className="h-3.5 w-3.5" aria-hidden />
                  Guided tour
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setHelpOpen(true);
                  }}
                >
                  <HelpCircle className="h-3.5 w-3.5" aria-hidden />
                  Help &amp; onboarding
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="hp-row-press flex w-full items-center gap-2 border-t border-hairline px-3 py-2 text-left text-xs text-danger hover:bg-overlay"
                  onClick={handleSignOut}
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden />
                  Sign out
                </button>
              </MotionDropdown>
            </div>
          ) : (
            <Button size="sm" variant="primary" onClick={() => navigate(ROUTES.login)}>
              Sign in
            </Button>
          )}

          <IconButton
            ref={mobileMenuTriggerRef}
            label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={mobileMenuOpen}
            aria-controls="dashboard-mobile-nav"
            className="lg:hidden"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X className="h-4 w-4" aria-hidden /> : <Menu className="h-4 w-4" aria-hidden />}
          </IconButton>
        </div>
      </div>

      {/* Mobile / Tablet navigation panel */}
      {mobileMenuOpen ? (
        <div
          id="dashboard-mobile-nav"
          className="border-t border-hairline bg-base shadow-lg lg:hidden"
        >
          <nav aria-label="Primary" className="mx-auto max-h-[calc(100dvh-4rem)] max-w-[1440px] overflow-y-auto px-4 py-3 space-y-4">
            {[...NAV_GROUPS, ...UTILITY_NAV_GROUPS].map((group) => (
              <div key={group.label}>
                <p className="mb-1 px-2 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-muted">
                  {group.label}
                </p>
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          end={item.end}
                          onClick={() => setMobileMenuOpen(false)}
                          className={({ isActive }) =>
                            cn(
                              'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs transition-colors',
                              isActive
                                ? 'bg-accent/10 font-medium text-ink'
                                : 'text-ink-secondary hover:bg-overlay hover:text-ink'
                            )
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                          <span>{item.label}</span>
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <div className="border-t border-hairline pt-2 space-y-0.5">
              <button
                type="button"
                data-testid="sidebar-guided-tour"
                onClick={() => {
                  setMobileMenuOpen(false);
                  startTour(GUIDANCE_IDS.workspaceTour, { isManual: true, startAt: 0 });
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
              >
                <Compass className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                <span>Guided Tour</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setHelpOpen(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink xl:hidden"
              >
                <HelpCircle className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                <span>Help and onboarding</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openFeedbackModal('bug_report');
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
              >
                <MessageSquarePlus className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                <span>Send Feedback</span>
              </button>
              <div className="flex items-center justify-between gap-2 px-2.5 py-2 sm:hidden">
                <span className="text-xs text-ink-secondary">Theme</span>
                <div className="inline-flex rounded-md border border-hairline bg-inset/70 p-0.5">
                  {THEME_OPTIONS.map((option) => {
                    const active = theme === option.value;
                    const Icon = option.value === 'light' ? Sun : option.value === 'dark' ? Moon : Monitor;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setTheme(option.value)}
                        className={cn(
                          'inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] transition-colors',
                          active ? 'bg-raised font-medium text-ink' : 'text-ink-muted hover:text-ink'
                        )}
                      >
                        <Icon className="h-3 w-3" aria-hidden />
                        <span>{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </nav>
        </div>
      ) : null}

      {/* Create Workspace Modal */}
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
    </header>
  );
};
