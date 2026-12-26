'use client';

import React, { useLayoutEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Cog, MessageSquarePlus, Plug, ShieldCheck, Users } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { cn } from '../../lib/cn';
import { SlidingPillGroup } from '../../components/ui/MotionPrimitives';

const SETTINGS_ITEMS = [
  { to: ROUTES.settingsGeneral, label: 'General', icon: Cog },
  { to: ROUTES.members, label: 'Members', icon: Users },
  { to: ROUTES.security, label: 'Security', icon: ShieldCheck },
  { to: ROUTES.integrations, label: 'Integrations', icon: Plug },
  { to: ROUTES.feedback, label: 'Feedback', icon: MessageSquarePlus },
] as const;

/** Shared chrome for /app/settings/*: one ordered segmented control with a spring active pill. */
export const SettingsLayout: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const scrollerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const active = scroller.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const desired =
      scroller.scrollLeft +
      (activeRect.left - scrollerRect.left) +
      activeRect.width / 2 -
      scroller.clientWidth / 2;
    scroller.scrollLeft = Math.min(maxScroll, Math.max(0, desired));
  }, [location.pathname]);

  return (
    <>
      <div data-tour="settings-tabs" className="mb-5 min-w-0">
        <div
          ref={scrollerRef}
          data-testid="settings-tabs-scroller"
          className="scrollbar-none w-fit max-w-full overflow-x-auto"
        >
          <SlidingPillGroup
            activeKey={location.pathname}
            orientation="horizontal"
            className="rounded-lg border border-hairline bg-raised/75 p-1.5"
          >
            <nav
              aria-label="Settings sections"
              className="relative z-10 flex flex-nowrap items-center gap-1"
            >
              {SETTINGS_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end
                    className={({ isActive }) =>
                      cn(
                        'hp-press relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                        isActive
                          ? 'text-[var(--hp-accent-fg)]'
                          : 'text-ink-secondary hover:text-ink'
                      )
                    }
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    {item.label}
                  </NavLink>
                );
              })}
            </nav>
          </SlidingPillGroup>
        </div>
      </div>
      {children ?? <Outlet />}
    </>
  );
};

export default SettingsLayout;
