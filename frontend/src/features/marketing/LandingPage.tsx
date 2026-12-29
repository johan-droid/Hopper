'use client';

import { useEffect } from 'react';
import { useResolvedTheme } from '../../lib/theme';
import { describeOAuthCallbackError } from '../auth/auth-errors';
import { AuthModal } from '../auth/components/AuthModal';
import { useAuthModalStore } from '../auth/hooks/useAuthModal';
import { LandingNav } from './landing/LandingNav';
import { HeroSection } from './landing/HeroSection';
import { BentoFeaturesSection } from './landing/BentoFeaturesSection';
import { HowItWorksSection } from './landing/HowItWorksSection';
import { SecurityTrustStrip } from './landing/SecurityTrustStrip';
import { FinalCtaSection } from './landing/FinalCtaSection';
import { LandingFooter } from './landing/LandingFooter';

export default function LandingPage() {
  const resolvedTheme = useResolvedTheme();
  const openModal = useAuthModalStore((state) => state.openModal);

  // Surface OAuth cancellation or callback errors directly inside the shared modal
  // without breaking the landing page underneath.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error');
    if (!oauthError) return;

    const description = params.get('error_description');
    openModal({
      mode: 'signin',
      error: describeOAuthCallbackError(oauthError, description),
    });

    params.delete('error');
    params.delete('error_description');
    const cleanSearch = params.toString() ? `?${params.toString()}` : '';
    window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch}`);
  }, [openModal]);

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

      <AuthModal />
    </div>
  );
}
