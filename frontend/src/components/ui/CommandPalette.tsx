import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ALL_NAV_GROUPS, ROUTES } from '../../lib/routes';
import { useUiStore } from '../../store/useAppStore';
import { cn } from '../../lib/cn';
import { MOTION_DURATION, useAnimatedPresence, useScrollLock } from './motion';
import { ClickPulseOverlay, useClickPulse } from './MotionPrimitives';
import { signOut } from '../../features/auth/useSession';
import { useOnboarding } from '../../features/onboarding/OnboardingProvider';
import { useWorkspace } from '../../features/workspace/WorkspaceProvider';
import { GUIDANCE_IDS } from '../../features/onboarding/tourDefinitions';
import {
  Compass,
  CornerDownLeft,
  HelpCircle,
  Layers,
  LogOut,
  Monitor,
  Moon,
  Search,
  Sun,
  Terminal,
} from 'lucide-react';

interface Command {
  id: string;
  label: string;
  section: 'Navigate' | 'Workspaces' | 'Actions';
  keywords: string;
  run: () => void;
  icon: React.ComponentType<{ className?: string }>;
}

const CommandRowButton: React.FC<{
  id: string;
  active: boolean;
  onMouseEnter: () => void;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ id, active, onMouseEnter, onClick, children }) => {
  const { pulses, triggerPulse, removePulse } = useClickPulse();
  return (
    <button
      id={id}
      role="option"
      aria-selected={active}
      onMouseEnter={onMouseEnter}
      onPointerDown={triggerPulse}
      onClick={onClick}
      className={cn(
        'hp-row-press flex w-full items-center gap-2.5 overflow-hidden px-3 py-2 text-left text-xs',
        active ? 'bg-[var(--hp-accent-soft)] text-ink' : 'text-ink-secondary'
      )}
    >
      <ClickPulseOverlay pulses={pulses} onDone={removePulse} />
      {children}
    </button>
  );
};

export const CommandPalette: React.FC = () => {
  const navigate = useNavigate();
  const open = useUiStore((state) => state.commandPaletteOpen);
  const setOpen = useUiStore((state) => state.setCommandPaletteOpen);
  const setTheme = useUiStore((state) => state.setTheme);
  const { startTour, setHelpOpen } = useOnboarding();
  const { workspaces, workspaceId, setWorkspaceId } = useWorkspace();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const { mounted, exiting: closing } = useAnimatedPresence(open, MOTION_DURATION.fast);
  useScrollLock(mounted);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  const commands = useMemo<Command[]>(() => {
    const navigation = ALL_NAV_GROUPS.flatMap((group) =>
      group.items.map((item) => ({
        id: `nav-${item.to}`,
        label: item.label,
        section: 'Navigate' as const,
        keywords: `${item.description} ${group.label}`,
        run: () => navigate(item.to),
        icon: item.icon,
      }))
    );
    const workspaceCommands = workspaces.map((ws) => ({
      id: `workspace-${ws.id}`,
      label: `Switch workspace: ${ws.name}`,
      section: 'Workspaces' as const,
      keywords: `workspace tenant switch ${ws.name} ${ws.type}`,
      run: () => {
        if (ws.id !== workspaceId) setWorkspaceId(ws.id);
        navigate(ROUTES.overview);
      },
      icon: Layers,
    }));

    return [
      {
        id: 'action-diagnose-log',
        label: 'Paste CI log to diagnose',
        section: 'Actions',
        keywords: 'instant adhoc sample log investigate triage run diagnosis',
        run: () => navigate(ROUTES.investigations),
        icon: Terminal,
      },
      ...navigation,
      ...workspaceCommands,
      {
        id: 'action-theme-light',
        label: 'Theme: Light',
        section: 'Actions',
        keywords: 'appearance colour contrast light paper',
        run: () => setTheme('light'),
        icon: Sun,
      },
      {
        id: 'action-theme-dark',
        label: 'Theme: Dark',
        section: 'Actions',
        keywords: 'appearance colour contrast dark forest',
        run: () => setTheme('dark'),
        icon: Moon,
      },
      {
        id: 'action-theme-system',
        label: 'Theme: System (match OS)',
        section: 'Actions',
        keywords: 'appearance os system auto',
        run: () => setTheme('system'),
        icon: Monitor,
      },
      {
        id: 'action-guided-tour',
        label: 'Start / Restart guided tour',
        section: 'Actions',
        keywords: 'onboarding walkthrough help chapters tour',
        run: () => startTour(GUIDANCE_IDS.workspaceTour, { isManual: true, startAt: 0 }),
        icon: Compass,
      },
      {
        id: 'action-help-hub',
        label: 'Open help & onboarding hub',
        section: 'Actions',
        keywords: 'help documentation tips checklist',
        run: () => setHelpOpen(true),
        icon: HelpCircle,
      },
      {
        id: 'action-signout',
        label: 'Sign out',
        section: 'Actions',
        keywords: 'logout session',
        run: () => {
          void signOut().then((result) =>
            navigate(result.serverRevoked ? ROUTES.landing : ROUTES.login, { replace: true })
          );
        },
        icon: LogOut,
      },
    ];
  }, [navigate, setHelpOpen, setTheme, startTour, workspaces, workspaceId, setWorkspaceId]);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter((command) =>
      `${command.label} ${command.keywords}`.toLowerCase().includes(needle)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!open);
        return;
      }
      if (!open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusTimer);
      previouslyFocused.current?.focus();
    };
  }, [open]);

  if (!mounted) return null;

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Tab') {
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'input, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      );
      if (focusable && focusable.length > 0) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = results[activeIndex];
      if (command) {
        command.run();
        setOpen(false);
      }
    }
  };

  return (
    <div
      className={cn(
        'fixed inset-0 z-layer-modal flex items-start justify-center overscroll-contain bg-canvas/80 p-4 pt-[12vh]',
        closing ? 'modal-backdrop-exit pointer-events-none' : 'modal-backdrop-enter'
      )}
    >
      <div className="absolute inset-0" aria-hidden onClick={() => setOpen(false)} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className={cn(
          'relative w-full max-w-xl overflow-hidden rounded-lg border border-hairline bg-raised shadow-raised',
          closing ? 'modal-panel-exit' : 'hp-pop-in'
        )}
      >
        <div className="flex items-center gap-2 border-b border-hairline px-3">
          <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search pages, workspaces, and actions…"
            aria-label="Search commands"
            aria-controls="command-results"
            aria-activedescendant={results[activeIndex] ? `command-${results[activeIndex].id}` : undefined}
            className="h-11 w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <kbd className="hidden shrink-0 rounded border border-hairline px-1.5 py-0.5 font-mono text-[11px] text-ink-muted sm:block">
            Esc
          </kbd>
        </div>

        <ul id="command-results" role="listbox" className="max-h-80 overflow-y-auto py-1">
          {results.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs text-ink-muted">No matching commands.</li>
          ) : (
            results.map((command, index) => {
              const Icon = command.icon;
              return (
                <li key={command.id} role="presentation">
                  <CommandRowButton
                    id={`command-${command.id}`}
                    active={index === activeIndex}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      command.run();
                      setOpen(false);
                    }}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                    <span className="flex-1 truncate">{command.label}</span>
                    <span className="text-xs text-ink-faint">
                      {command.section}
                    </span>
                    {index === activeIndex ? (
                      <CornerDownLeft className="h-3 w-3 text-ink-muted" aria-hidden />
                    ) : null}
                  </CommandRowButton>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
};
