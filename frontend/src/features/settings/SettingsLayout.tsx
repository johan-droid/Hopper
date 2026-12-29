'use client';

import React, { useLayoutEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import { Cog, MessageSquarePlus, Plug, ShieldCheck, Users } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { cn } from '../../lib/cn';
import { useReducedMotion } from '../../components/ui/motion';

const SETTINGS_ITEMS = [
  { to: ROUTES.settingsGeneral, label: 'General', icon: Cog },
  { to: ROUTES.members, label: 'Members', icon: Users },
  { to: ROUTES.security, label: 'Security', icon: ShieldCheck },
  { to: ROUTES.integrations, label: 'Integrations', icon: Plug },
  { to: ROUTES.feedback, label: 'Feedback', icon: MessageSquarePlus },
] as const;

/** Contextual Linear-style underline tab bar for /app/settings/*. */
export const SettingsLayout: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const reduced = useReducedMotion();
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
      <div data-tour="settings-tabs" className="mb-6 border-b border-hairline">
        <div
          ref={scrollerRef}
          data-testid="settings-tabs-scroller"
          className="scrollbar-none max-w-full overflow-x-auto"
        >
          <nav
            aria-label="Settings sections"
            className="flex flex-nowrap items-center gap-1"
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
                      'relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 pb-2.5 pt-1 text-[13px] transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                      isActive
                        ? 'font-medium text-ink'
                        : 'text-ink-secondary hover:text-ink'
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
                      <span>{item.label}</span>
                      {isActive ? (
                        <motion.span
                          layoutId="settings-active-underline"
                          transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38 }}
                          className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-accent"
                          aria-hidden
                        />
                      ) : null}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>
      </div>
      {children ?? <Outlet />}
    </>
  );
};

export default SettingsLayout;
