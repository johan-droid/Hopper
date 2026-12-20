'use client';

import { useResolvedTheme } from '../../lib/theme';
import { LandingNav } from './landing/LandingNav';
import { HeroSection } from './landing/HeroSection';
import { BentoFeaturesSection } from './landing/BentoFeaturesSection';
import { HowItWorksSection } from './landing/HowItWorksSection';
import { SecurityTrustStrip } from './landing/SecurityTrustStrip';
import { FinalCtaSection } from './landing/FinalCtaSection';
import { LandingFooter } from './landing/LandingFooter';

export default function LandingPage() {
  const resolvedTheme = useResolvedTheme();

  return (
    <div
      className="hop-landing lp-root min-h-screen w-full overflow-x-clip bg-[var(--lp-bg)] text-[var(--lp-text)] antialiased"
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
