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
import { FeedbackWidget } from '../../features/feedback/FeedbackWidget';
import { QuickStartStrip } from './QuickStartStrip';
import { AgeAttestationGate } from '../../features/auth/AgeAttestationGate';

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
      <div className="relative isolate flex min-h-screen bg-canvas text-ink">
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <div className="absolute inset-0 hop-app-glow" />
          <div className="absolute inset-x-0 top-0 h-[32rem] hop-app-grid" />
          <div className="absolute inset-0 bg-radial-vignette opacity-60" />
        </div>

        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-layer-modal focus:rounded-md focus:border focus:border-accent focus:bg-raised focus:px-3 focus:py-2 focus:text-xs focus:text-ink"
        >
          Skip to content
        </a>

        <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onOpenMobileNav={() => setMobileNavOpen(true)} />
          <main
            id="main-content"
            className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-7 md:px-7 lg:px-9 lg:py-9"
          >
            <QuickStartStrip />
            <MotionPage routeKey={location.pathname}>
              {children ?? <Outlet />}
            </MotionPage>
          </main>
          <footer className="mt-auto border-t border-hairline px-4 py-3.5 md:px-7 lg:px-9">
            <div className="mx-auto flex w-full max-w-[1560px] flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent" />
                Hopper: CI failure diagnosis
              </span>
              <span className="text-ink-faint">
                Signed webhooks · Scrubbed logs · SHA-256 signatures
              </span>
            </div>
          </footer>
        </div>

        <CommandPalette />
        <WelcomeModal />
        <TourSpotlightOverlay />
        <HelpHubModal />
        <FeedbackWidget />
        <AgeAttestationGate />
      </div>
    </OnboardingProvider>
  );
};
