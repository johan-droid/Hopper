'use client';

import { useEffect } from 'react';
import { useResolvedTheme } from '../../lib/theme';
import { ROUTES } from '../../lib/routes';
import { LandingNav } from './landing/LandingNav';
import { HeroSection } from './landing/HeroSection';
import { BentoFeaturesSection } from './landing/BentoFeaturesSection';
import { HowItWorksSection } from './landing/HowItWorksSection';
import { SecurityTrustStrip } from './landing/SecurityTrustStrip';
import { FinalCtaSection } from './landing/FinalCtaSection';
import { LandingFooter } from './landing/LandingFooter';

export default function LandingPage() {
  const resolvedTheme = useResolvedTheme();

  // Forward OAuth cancellation or callback errors directly to the dedicated /login page.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error');
    if (!oauthError) return;

    const next = new URLSearchParams();
    next.set('error', oauthError);
    const description = params.get('error_description');
    if (description) next.set('error_description', description);
    window.location.replace(`${ROUTES.login}?${next.toString()}`);
  }, []);

  return (
    <div
      className="lp-root min-h-screen w-full overflow-x-clip bg-[var(--lp-bg)] text-[var(--lp-text)] antialiased"
      data-theme={resolvedTheme}
    >
      <a href="#main-content" className="lp-skip-link">
        Skip to main content
      </a>

      <LandingNav />

      <main id="main-content">
        <HeroSection />
        <BentoFeaturesSection />
        <HowItWorksSection />
        <SecurityTrustStrip />
        <FinalCtaSection />
      </main>

      <LandingFooter />
    </div>
  );
}
