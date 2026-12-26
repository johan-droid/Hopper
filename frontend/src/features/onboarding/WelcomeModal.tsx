import React from 'react';
import { Dialog } from '../../components/ui/Dialog';
import { Badge, Button } from '../../components/ui/primitives';
import { HopperMark } from '../marketing/brand';
import { Clock, Sparkles } from 'lucide-react';
import { useOnboarding } from './OnboardingProvider';
import { GUIDANCE_IDS, TOUR_DEFINITIONS } from './tourDefinitions';

export const WelcomeModal: React.FC = () => {
  const { welcomeOpen, dismissWelcome } = useOnboarding();
  const tour = TOUR_DEFINITIONS[GUIDANCE_IDS.workspaceTour];
  const chapters = tour.chapters ?? [];

  return (
    <Dialog
      open={welcomeOpen}
      onClose={() => dismissWelcome(false)}
      title="Welcome to Hopper"
      description="Your engineering intelligence workspace. Monitor repository health, understand pipeline failures, identify flaky tests and investigate issues with AI-powered diagnostics."
      className="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => dismissWelcome(false)}>
            Skip for now
          </Button>
          <Button variant="primary" size="sm" onClick={() => dismissWelcome(true)}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            Start guided tour
          </Button>
        </div>
      }
    >
      <div className="space-y-4" data-testid="welcome-modal">
        <div className="rounded-xl border border-hairline bg-inset px-4 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="hop-brand-tile flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                <HopperMark variant="dark" className="hidden h-5 w-6 dark:block" />
                <HopperMark variant="light" className="block h-5 w-6 dark:hidden" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">Interactive Field Tour</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">{tour.subtitle}</p>
              </div>
            </div>
            <Badge tone="accent">
              <Clock className="h-3 w-3" aria-hidden />
              ~{tour.estimatedMinutes} min
            </Badge>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3 text-[11px] text-ink-muted">
            <span className="rounded-full border border-hairline bg-raised px-2 py-0.5">
              {chapters.length} chapters
            </span>
            <span className="rounded-full border border-hairline bg-raised px-2 py-0.5">
              {tour.steps.length} steps
            </span>
            <span className="rounded-full border border-hairline bg-raised px-2 py-0.5">
              Resume anytime
            </span>
            <span className="ml-auto">Skips are saved — restart from Help or Settings.</span>
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
            Your path
          </p>
          <ol data-testid="welcome-chapter-path" className="mt-2 grid gap-1.5 sm:grid-cols-2 sm:gap-2">
            {chapters.map((chapter, index) => (
              <li
                key={chapter.id}
                className={`flex items-start gap-2.5 rounded-lg border border-hairline bg-raised px-3 py-1.5 sm:py-2 ${
                  index === chapters.length - 1 ? 'sm:col-span-2' : ''
                }`}
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-accent/30 bg-accent/10 text-[10px] font-semibold tabular-nums text-accent">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-ink">{chapter.title}</span>
                  <span className="mt-0.5 hidden text-[11px] leading-relaxed text-ink-muted sm:block">
                    {chapter.summary}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          You can skip or restart this tour anytime from the Help menu in the top bar.
        </p>
      </div>
    </Dialog>
  );
};
