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
      <div className="flex min-h-screen bg-canvas">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-layer-modal focus:rounded-md focus:bg-raised focus:px-3 focus:py-2 focus:text-xs focus:text-ink"
        >
          Skip to content
        </a>

        <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onOpenMobileNav={() => setMobileNavOpen(true)} />
          <main id="main-content" className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 md:px-6 lg:px-8">
            <MotionPage routeKey={location.pathname}>
              {children ?? <Outlet />}
            </MotionPage>
          </main>
          <footer className="border-t border-hairline px-4 py-3 text-[10px] text-ink-muted md:px-6">
            Hopper — CI/CD failure diagnosis · Supabase · Cloudflare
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
