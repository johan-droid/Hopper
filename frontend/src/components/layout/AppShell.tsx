import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { CommandPalette } from '../ui/CommandPalette';
import { MotionPage } from '../ui/motion';
import { OnboardingProvider } from '../../features/onboarding/OnboardingProvider';
import { WelcomeModal } from '../../features/onboarding/WelcomeModal';
import { TourSpotlightOverlay } from '../../features/onboarding/TourSpotlightOverlay';
import { HelpHubModal } from '../../features/onboarding/HelpHubModal';

export const AppShell: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const location = useLocation();

  return (
    <OnboardingProvider>
      {/*
       * `isolate` makes this shell a stacking context, so the Layer 0 ambient
       * environment can sit at -z-10: above the canvas fill it is painted on,
       * below every piece of real content, and never intercepting a click.
       */}
      <div className="relative isolate flex min-h-screen bg-canvas">
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <div className="absolute inset-0 ambient-aurora" />
          <div className="absolute inset-x-0 top-0 h-[34rem] ambient-grid" />
          <div className="absolute inset-0 bg-radial-vignette" />
        </div>

        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-layer-modal focus:rounded-md focus:bg-raised focus:px-3 focus:py-2 focus:text-xs focus:text-ink"
        >
          Skip to content
        </a>

        <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onOpenMobileNav={() => setMobileNavOpen(true)} />
          <main
            id="main-content"
            className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 md:px-6 lg:px-8 lg:py-8"
          >
            <MotionPage routeKey={location.pathname}>
              {children ?? <Outlet />}
            </MotionPage>
          </main>
          <footer className="mt-auto border-t border-hairline px-4 py-3.5 md:px-6">
            <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 text-[10px] text-ink-faint">
              <span className="flex items-center gap-2">
                <span aria-hidden className="h-1 w-1 rounded-full bg-accent/70" />
                Hopper · CI/CD failure diagnosis
              </span>
              <span className="font-mono text-ink-faint/80">Supabase · Vercel</span>
            </div>
          </footer>
        </div>

        <CommandPalette />
        <WelcomeModal />
        <TourSpotlightOverlay />
        <HelpHubModal />
      </div>
    </OnboardingProvider>
  );
};
