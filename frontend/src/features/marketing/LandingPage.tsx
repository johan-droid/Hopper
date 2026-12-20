'use client';


import { ThemeToggle } from '@/features/marketing/ThemeToggle';
import { LandingNav } from '@/features/marketing/landing/LandingNav';
import { HeroSection } from '@/features/marketing/landing/HeroSection';
import { BentoFeaturesSection } from '@/features/marketing/landing/BentoFeaturesSection';
import { HowItWorksSection } from '@/features/marketing/landing/HowItWorksSection';
import { SecurityTrustStrip } from '@/features/marketing/landing/SecurityTrustStrip';
import { FinalCtaSection } from '@/features/marketing/landing/FinalCtaSection';
import { LandingFooter } from '@/features/marketing/landing/LandingFooter';

export default function LandingPage() {
  return (
    <main className="relative">
      {/* Theme toggle in the global header is handled by LandingNav; keep a
          visible toggle in the landing hero for unauthenticated visitors. */}
      <ThemeToggle />

      <LandingNav />

      <HeroSection />

      <BentoFeaturesSection />

      <HowItWorksSection />

      <SecurityTrustStrip />

      <FinalCtaSection />

      <LandingFooter />
    </main>
  );
}