'use client';

import { useResolvedTheme } from '../../lib/theme';
import { LandingNav } from './landing/nav';
import { LandingHero } from './landing/hero';
import { ProblemSection } from './landing/problem';
import { HowItWorksSection } from './landing/how-it-works';
import { CapabilitiesSection } from './landing/capabilities';
import { SecuritySection } from './landing/security';
import { IntegrationsSection } from './landing/integrations';
import { PricingSection } from './landing/pricing';
import { FaqSection } from './landing/faq';
import { CtaFooter } from './landing/cta-footer';

/**
 * The public landing page. `hop-landing` scopes the paper/forest identity and
 * its tokens to this route; the authenticated app keeps the shared system.
 */
export default function LandingPage() {
  const resolvedTheme = useResolvedTheme();
  return (
    <div
      className="hop-landing min-h-screen bg-lh-paper text-lh-ink antialiased"
      data-theme={resolvedTheme}
    >
      <LandingNav />
      <main>
        <LandingHero />
        <ProblemSection />
        <HowItWorksSection />
        <CapabilitiesSection />
        <SecuritySection />
        <IntegrationsSection />
        <PricingSection />
        <FaqSection />
      </main>
      <CtaFooter />
    </div>
  );
}
