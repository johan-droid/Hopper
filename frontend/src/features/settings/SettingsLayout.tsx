'use client';

import React from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ROUTES } from '../../lib/routes';
import { cn } from '../../lib/cn';
import { SlidingPillGroup } from '../../components/ui/MotionPrimitives';

const SETTINGS_GROUPS = [
  {
    label: 'Workspace',
    items: [{ to: ROUTES.settingsGeneral, label: 'General' }],
  },
  {
    label: 'Team',
    items: [{ to: ROUTES.members, label: 'Members' }],
  },
  {
    label: 'Security',
    items: [{ to: ROUTES.security, label: 'Security' }],
  },
  {
    label: 'Connections & support',
    items: [
      { to: ROUTES.integrations, label: 'Integrations' },
      { to: ROUTES.feedback, label: 'Feedback' },
    ],
  },
] as const;

/** Shared chrome for /app/settings/*: grouped sub-navigation with spring active indicator. */
export const SettingsLayout: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  return (
    <>
      <div data-tour="settings-tabs" className="mb-5">
        <SlidingPillGroup
          activeKey={location.pathname}
          orientation="horizontal"
          className="inline-block max-w-full rounded-lg border border-hairline bg-raised/75 p-1.5"
        >
          <nav
            aria-label="Settings sections"
            className="relative z-10 flex flex-wrap items-center gap-x-4 gap-y-2 px-1.5 py-0.5"
          >
            {SETTINGS_GROUPS.map((group) => (
              <div key={group.label} className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-ink-muted">
                  {group.label}
                </span>
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end
                    className={({ isActive }) =>
                      cn(
                        'hp-press relative z-10 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                        isActive
                          ? 'text-[var(--hp-accent-fg)]'
                          : 'text-ink-secondary hover:text-ink'
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
        </SlidingPillGroup>
      </div>
      {children ?? <Outlet />}
    </>
  );
};

export default SettingsLayout;
