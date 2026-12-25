import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { signOut, useSession, syncGitHub } from '../../features/auth/useSession';
import { useHealthQuery, queryKeys } from '../../api/hooks';
import { useUiStore } from '../../store/useAppStore';
import { useWorkspace } from '../../features/workspace/WorkspaceProvider';
import { Button, IconButton, Kbd, StatusDot, GithubIcon } from '../ui/primitives';
import { ClickPulseOverlay, useClickPulse } from '../ui/MotionPrimitives';
import { Tooltip, useToast } from '../ui/feedback';
import { MotionDropdown } from '../ui/motion';
import { ALL_NAV_GROUPS, ROUTES, SETTINGS_TABS } from '../../lib/routes';
import { Check, Command, Compass, HelpCircle, LogOut, Menu, MessageSquarePlus, Monitor, Moon, Search, Sun, User, RefreshCw } from 'lucide-react';
import { useOnboarding } from '../../features/onboarding/OnboardingProvider';
import { GUIDANCE_IDS } from '../../features/onboarding/tourDefinitions';
import { THEME_OPTIONS, useResolvedTheme } from '../../lib/theme';
import { NotificationsMenu } from '../../features/feedback/NotificationsMenu';

function resolveSectionLabel(pathname: string): string {
  if (pathname.startsWith('/app/settings')) return 'Settings';
  if (pathname.startsWith('/app/repositories/')) return 'Repositories';
  if (pathname.startsWith('/app/failures/')) return 'Pipeline Activity';
  if (pathname.startsWith('/app/investigations/')) return 'Investigations';
  const match = ALL_NAV_GROUPS.flatMap((group) => group.items).find((item) =>
    pathname === item.to || (item.to !== ROUTES.overview && pathname.startsWith(`${item.to}/`))
  );
  return match?.label ?? 'Console';
}

function resolveDetailLabel(pathname: string): string | null {
  if (pathname.startsWith('/app/settings')) {
    return SETTINGS_TABS.find((tab) => tab.to === pathname)?.label ?? null;
  }
  const nested = pathname.match(/^\/app\/(repositories|failures|investigations)\/(.+)$/);
  if (nested) {
    try {
      return decodeURIComponent(nested[2]);
    } catch {
      return nested[2];
    }
  }
  return null;
}

export const Topbar: React.FC<{ onOpenMobileNav: () => void }> = ({ onOpenMobileNav }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { user, isAuthenticated } = useSession();
  const { workspaceId, workspace } = useWorkspace();
  const { setHelpOpen, startTour } = useOnboarding();
  const { data: health, isLoading: healthLoading, isError: healthError } = useHealthQuery();
  const setCommandPaletteOpen = useUiStore((state) => state.setCommandPaletteOpen);
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const resolvedTheme = useResolvedTheme();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const userMenuTriggerRef = React.useRef<HTMLButtonElement>(null);
  const themeMenuTriggerRef = React.useRef<HTMLButtonElement>(null);
  const { pulses: cmdPulses, triggerPulse: triggerCmdPulse, removePulse: removeCmdPulse } = useClickPulse();

  const healthy = health?.status === 'healthy';
  const statusTone = healthLoading ? 'neutral' : healthError ? 'danger' : healthy ? 'success' : 'warning';
  const statusLabel = healthLoading
    ? 'Checking API'
    : healthError
      ? 'API unreachable'
      : healthy
        ? 'All systems operational'
        : 'Degraded';

  const handleSyncGitHub = async () => {
    setSyncing(true);
    try {
      await syncGitHub({ workspaceId: workspaceId ?? undefined });
      await queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
      toast.push({
        tone: 'neutral',
        title: 'GitHub sync queued',
        description: 'Repository discovery is running in the background.',
      });
    } catch (err: any) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
      const needsReauth = err?.code === 'SYNC_REAUTH_REQUIRED' || err?.status === 401;
      toast.push({
        tone: 'danger',
        title: needsReauth ? 'Reconnect GitHub to sync' : 'GitHub Sync Failed',
        description: needsReauth
          ? 'Your GitHub authorization expired or was revoked. Reconnect GitHub from the Quick Start strip or sign in again.'
          : err?.message || 'Could not queue GitHub synchronization.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    const result = await signOut();
    navigate(result.serverRevoked ? ROUTES.landing : ROUTES.login, { replace: true });
  };

  const currentNavLabel = resolveSectionLabel(location.pathname);
  const detailLabel = resolveDetailLabel(location.pathname);

  return (
    <header className="hop-topbar sticky top-0 z-layer-shell flex h-14 items-center gap-2 border-b border-hairline px-3 backdrop-blur-xl md:gap-2.5 md:px-5">
      <IconButton label="Open navigation" className="md:hidden" onClick={onOpenMobileNav}>
        <Menu className="h-4 w-4" aria-hidden />
      </IconButton>

      {/*
       * Field-guide breadcrumb: workspace → section → detail. Every page
       * repeats its own h1 in PageHeader, so this stays an orientation cue.
       */}
      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 lg:flex">
        {workspace?.name ? (
          <>
            <Link
              to={ROUTES.overview}
              className="truncate text-xs font-medium text-ink-muted transition-colors hover:text-ink"
            >
              {workspace.name}
            </Link>
            <span aria-hidden className="text-xs text-ink-faint">
              /
            </span>
          </>
        ) : null}
        <span className="truncate text-xs font-medium text-ink-secondary">{currentNavLabel}</span>
        {detailLabel ? (
          <>
            <span aria-hidden className="text-xs text-ink-faint">
              /
            </span>
            <span className="max-w-[18ch] truncate font-mono text-[11px] text-ink-muted">
              {detailLabel}
            </span>
          </>
        ) : null}
      </nav>

      <div className="flex-1" />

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
        <span className="hidden xl:inline">Search routes, actions…</span>
        <span className="hidden items-center gap-0.5 xl:flex">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <Tooltip label={statusLabel}>
        <div className="hidden items-center gap-1.5 rounded-md border border-hairline bg-raised/70 px-2.5 py-1 text-[11px] font-medium text-ink-secondary sm:flex">
          <StatusDot tone={statusTone} pulse={healthLoading} />
          <span className="hidden lg:inline">{statusLabel}</span>
        </div>
      </Tooltip>

      <div className="relative">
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
                className="hp-row-press flex w-full items-center justify-between px-3 py-2 text-left text-xs text-ink-secondary transition-colors duration-instant hover:bg-overlay hover:text-ink"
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
          onClick={() => setHelpOpen(true)}
        >
          <HelpCircle className="h-4 w-4" aria-hidden />
        </IconButton>
      </Tooltip>

      <Tooltip label="Send feedback or report a bug">
        <IconButton
          label="Send feedback"
          data-tour="feedback-button"
          onClick={() => useUiStore.getState().openFeedbackModal('bug_report')}
        >
          <MessageSquarePlus className="h-4 w-4" aria-hidden />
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
            className="hp-press flex h-8 items-center gap-2 rounded-md border border-hairline bg-raised/60 px-2 text-xs text-ink-secondary transition-colors duration-fast hover:border-ink-muted/50 hover:text-ink"
          >
            {user?.avatar_url || user?.avatarUrl ? (
              <img
                src={user.avatar_url || user.avatarUrl}
                alt={user.login || 'User'}
                width={20}
                height={20}
                loading="lazy"
                decoding="async"
                className="h-5 w-5 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent/20 text-[11px] font-semibold text-accent">
                {((user?.login || user?.email || 'U')[0]).toUpperCase()}
              </span>
            )}
            <span className="hidden max-w-[140px] truncate sm:inline">
              {user?.login ? `@${user.login}` : user?.email}
            </span>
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
              className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary transition-colors duration-instant hover:bg-overlay hover:text-ink"
              onClick={() => {
                setUserMenuOpen(false);
                void handleSyncGitHub();
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'motion-safe:animate-spin' : ''}`} />
              Sync GitHub Resources
            </button>
            <button
              type="button"
              role="menuitem"
              className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary transition-colors duration-instant hover:bg-overlay hover:text-ink"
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
              className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary transition-colors duration-instant hover:bg-overlay hover:text-ink"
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
              className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary transition-colors duration-instant hover:bg-overlay hover:text-ink"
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
              className="hp-row-press flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary transition-colors duration-instant hover:bg-overlay hover:text-ink"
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
              className="hp-row-press flex w-full items-center gap-2 border-t border-hairline px-3 py-2 text-left text-xs text-danger transition-colors duration-instant hover:bg-overlay"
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
    </header>
  );
};
