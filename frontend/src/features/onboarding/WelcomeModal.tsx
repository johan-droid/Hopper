import React from 'react';
import { Dialog } from '../../components/ui/Dialog';
import { Badge, Button } from '../../components/ui/primitives';
import { HopperMark } from '../marketing/brand';
import { Activity, Clock, GitBranch, Search, Sparkles } from 'lucide-react';
import { useOnboarding } from './OnboardingProvider';

export const WelcomeModal: React.FC = () => {
  const { welcomeOpen, dismissWelcome } = useOnboarding();

  return (
    <Dialog
      open={welcomeOpen}
      onClose={() => dismissWelcome(false)}
      title="Welcome to Hopper"
      description="Your engineering intelligence workspace. Monitor repository health, understand pipeline failures, identify flaky tests and investigate issues with AI-powered diagnostics."
      className="max-w-xl"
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
      <div className="space-y-3" data-testid="welcome-modal">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-inset/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="hop-brand-tile flex h-8 w-8 shrink-0 items-center justify-center rounded-md">
              <HopperMark variant="dark" className="hidden h-4 w-5 dark:block" />
              <HopperMark variant="light" className="block h-4 w-5 dark:hidden" />
            </span>
            <div>
              <p className="text-xs font-medium text-ink">Interactive Field Tour</p>
              <p className="text-[11px] text-ink-muted">7 chapters covering navigation, failure intelligence, diagnosis &amp; settings</p>
            </div>
          </div>
          <Badge tone="accent">
            <Clock className="h-3 w-3" aria-hidden />
            ~6 min
          </Badge>
        </div>

        <div className="grid gap-2.5">
          {[
            {
              icon: Activity,
              title: 'Understand failed CI/CD workflows',
              body: 'Inspect sliced, secret-scrubbed failure windows without digging through megabytes of raw terminal logs.',
            },
            {
              icon: GitBranch,
              title: 'Discover recurring and flaky failures',
              body: 'Group identical errors by normalized SHA-256 signature and track non-deterministic retry behavior.',
            },
            {
              icon: Search,
              title: 'Investigate failures and obtain actionable diagnoses',
              body: 'Review root-cause summaries, confidence estimates, and suggested fixes grounded in your log evidence.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-md border border-hairline bg-inset px-3.5 py-2.5"
              >
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-hairline bg-raised text-accent">
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink">{item.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-secondary">{item.body}</p>
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] text-ink-muted">
          You can skip or restart this tour anytime from the Help menu in the top bar.
        </p>
      </div>
    </Dialog>
  );
};
