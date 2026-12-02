import { LandingNav } from './landing/nav';
import { LandingHero } from './landing/hero';
import { ProblemSection } from './landing/problem';
import { HowItWorksSection } from './landing/how-it-works';
import { CapabilitiesSection } from './landing/capabilities';
import { IntegrationsSection } from './landing/integrations';
import { PricingSection } from './landing/pricing';
import { FaqSection } from './landing/faq';
import { CtaFooter } from './landing/cta-footer';

export default function LandingPage() {
  return (
    <div className="theme-solar min-h-screen bg-canvas text-ink antialiased">
      <LandingNav />
      <main>
        <LandingHero />
        <ProblemSection />
        <HowItWorksSection />
        <CapabilitiesSection />
        <IntegrationsSection />
        <PricingSection />
        <FaqSection />
      </main>
      <CtaFooter />
    </div>
  );
}
