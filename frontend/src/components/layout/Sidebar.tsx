import React, { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { cn } from '../../lib/cn';
import { NAV_GROUPS, ROUTES } from '../../lib/routes';
import { useUiStore } from '../../store/useAppStore';
import { useWorkspace } from '../../features/workspace/WorkspaceProvider';
import { IconButton, Spinner } from '../ui/primitives';
import { MotionDropdown } from '../ui/motion';
import { Check, ChevronDown, Layers, PanelLeftClose, PanelLeftOpen, X, Zap } from 'lucide-react';

export const Sidebar: React.FC<{ mobileOpen: boolean; onCloseMobile: () => void }> = ({
  mobileOpen,
  onCloseMobile,
}) => {
  const collapsed = useUiStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const { workspace, workspaces, setWorkspaceId, loading } = useWorkspace();
  const [isDesktop, setIsDesktop] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const workspaceTriggerRef = useRef<HTMLButtonElement>(null);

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
          'fixed inset-0 z-layer-scrim bg-black/60 backdrop-blur-[2px] transition-opacity duration-sidebar ease-standard md:hidden',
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
          'fixed inset-y-0 left-0 z-layer-modal flex flex-col border-r border-hairline bg-base md:z-layer-shell',
          'transition-[width,transform] duration-sidebar ease-standard md:static md:translate-x-0',
          collapsed ? 'md:w-[72px]' : 'md:w-60',
          'w-64',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div
          className={cn(
            'flex h-14 items-center justify-between gap-2 border-b border-hairline px-3',
            collapsed && 'md:justify-center md:gap-1 md:px-1.5'
          )}
        >
          <NavLink
            to={ROUTES.overview}
            data-tour="hopper-logo"
            className={cn(
              'flex min-w-0 items-center gap-2 rounded-md px-1 py-1 transition-colors duration-fast hover:bg-overlay/60',
              collapsed && 'md:gap-1 md:px-0'
            )}
            onClick={onCloseMobile}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg brand-surface text-accent-contrast shadow-[0_0_0_1px_rgb(var(--accent)/0.22),0_6px_18px_-8px_rgb(var(--accent)/0.7)] transition-transform duration-instant motion-safe:group-hover:scale-105">
              <Zap className="h-4 w-4" aria-hidden />
            </span>
            <span
              className={cn(
                'truncate text-sm font-semibold tracking-display text-ink transition-[opacity,transform] duration-fast ease-standard',
                collapsed && 'md:w-0 md:overflow-hidden md:opacity-0'
              )}
            >
              Hopper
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
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden />
              )}
            </IconButton>
          </div>
        </div>

        <div className="border-b border-hairline px-3 py-3" data-tour="workspace-selector">
          <span
            className={cn(
              'mb-1 block text-[10px] font-semibold uppercase tracking-eyebrow text-ink-faint transition-opacity duration-fast ease-standard',
              collapsed && 'md:h-0 md:mb-0 md:overflow-hidden md:opacity-0'
            )}
          >
            Workspace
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
                aria-label="Active workspace"
                title={collapsed ? workspace?.name ?? 'Select workspace' : undefined}
                onClick={() => setWorkspaceMenuOpen((open) => !open)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md border border-hairline bg-inset px-2 py-1.5 text-left text-xs text-ink',
                  'transition-[border-color,background-color] duration-fast ease-standard hover:border-ink-muted/40 hover:bg-overlay/40',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                  collapsed && 'md:justify-center md:px-0'
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Layers className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                  <span
                    className={cn(
                      'truncate transition-[opacity,transform] duration-fast ease-standard',
                      collapsed && 'md:w-0 md:overflow-hidden md:opacity-0'
                    )}
                  >
                    {workspace?.name ?? 'No workspace'}
                  </span>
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
                className="w-56 py-1"
              >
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
                          'flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors duration-instant',
                          selected ? 'bg-accent/10 font-medium text-ink' : 'text-ink-secondary hover:bg-overlay hover:text-ink'
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        <span className="text-[10px] uppercase tracking-eyebrow text-ink-faint">{item.type}</span>
                        {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden /> : null}
                      </button>
                    );
                  })
                )}
              </MotionDropdown>
            </div>
          )}
          {workspace ? (
            <p
              className={cn(
                'mt-1.5 truncate px-1 text-[10px] text-ink-muted transition-opacity duration-fast ease-standard',
                collapsed && 'md:mt-0 md:h-0 md:overflow-hidden md:opacity-0'
              )}
            >
              {workspace.type}
            </p>
          ) : null}
        </div>

        <nav aria-label="Primary" data-tour="sidebar-nav" className="flex-1 overflow-y-auto px-2 py-3">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="mb-5">
              {/* Section label doubles as a rule so groups separate structurally. */}
              <div
                className={cn(
                  'mb-1 flex items-center gap-2 px-2 transition-opacity duration-fast ease-standard',
                  collapsed && 'md:h-0 md:mb-0 md:overflow-hidden md:opacity-0'
                )}
              >
                <span className="text-[10px] font-semibold uppercase tracking-eyebrow text-ink-faint">
                  {group.label}
                </span>
                <span aria-hidden className="edge-highlight h-px flex-1 opacity-60" />
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        data-tour={item.to === ROUTES.investigations ? 'nav-investigations' : undefined}
                        onClick={onCloseMobile}
                        title={collapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            'group relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-xs transition-[color,background-color] duration-fast ease-standard',
                            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                            isActive
                              ? 'bg-accent/10 font-medium text-ink ring-1 ring-inset ring-accent/20'
                              : 'text-ink-secondary hover:bg-overlay/60 hover:text-ink'
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <span
                              aria-hidden
                              className={cn(
                                'absolute inset-y-1 left-0 w-[3px] rounded-full bg-accent transition-[opacity,transform] duration-fast ease-standard',
                                isActive
                                  ? 'scale-y-100 opacity-100 [box-shadow:0_0_12px_rgb(var(--accent)/0.5)]'
                                  : 'scale-y-50 opacity-0'
                              )}
                            />
                            <Icon
                              className={cn(
                                'h-4 w-4 shrink-0 transition-[color,transform] duration-fast ease-standard',
                                isActive
                                  ? 'text-accent'
                                  : 'text-ink-muted group-hover:text-ink-secondary motion-safe:group-hover:translate-x-[1px]'
                              )}
                              aria-hidden
                            />
                            <span
                              className={cn(
                                'whitespace-nowrap truncate transition-[opacity,transform] duration-fast ease-standard',
                                collapsed ? 'md:pointer-events-none md:w-0 md:overflow-hidden md:opacity-0 md:-translate-x-1' : 'opacity-100 translate-x-0'
                              )}
                            >
                              {item.label}
                            </span>
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div
          className={cn(
            'flex items-center justify-between border-t border-hairline px-3 py-2.5 text-[10px] text-ink-faint',
            collapsed && 'md:sr-only'
          )}
        >
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-1 w-1 rounded-full bg-accent/70" />
            Hopper Engine
          </span>
          <span className="rounded border border-hairline bg-overlay/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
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
