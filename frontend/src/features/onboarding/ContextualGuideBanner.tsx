import React from 'react';
import { Info, X } from 'lucide-react';
import { Button, IconButton } from '../../components/ui/primitives';
import { useOnboarding } from './OnboardingProvider';
import { evaluateGuidanceEligibility } from './lifecycle';

export interface ContextualGuideBannerProps {
  guidanceId: string;
  title: string;
  body: string;
  className?: string;
}

/**
 * Lightweight, independently dismissible first-visit contextual note.
 * Respects active overlays, global auto-tips preference, and the 30-day dismissal policy.
 */
export const ContextualGuideBanner: React.FC<ContextualGuideBannerProps> = ({
  guidanceId,
  title,
  body,
  className = '',
}) => {
  const {
    records,
    loading,
    welcomeOpen,
    helpOpen,
    activeTour,
    autoTipsDisabled,
    dismissContextualNote,
    setHelpOpen,
  } = useOnboarding();

  if (loading) return null;

  const eligibility = evaluateGuidanceEligibility({
    records,
    entry: {
      guidanceId,
      guidanceVersion: 1,
      type: 'contextual_note',
      scope: 'user',
    },
    hasActiveOverlay: Boolean(activeTour || welcomeOpen || helpOpen),
    // Inline contextual notes are non-blocking and do not consume the modal session cap.
    autoPromptsShownInSession: 0,
    autoTipsDisabled,
    inRelevantContext: true,
  });

  if (!eligibility.eligible) return null;

  return (
    <aside
      aria-label={title}
      data-testid={`contextual-guide-${guidanceId}`}
      className={`mb-4 flex items-start justify-between gap-3 rounded-lg border border-hairline bg-raised px-4 py-3 ${className}`}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink">{title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">{body}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="active:translate-y-px disabled:opacity-55"
          onClick={() => setHelpOpen(true)}
          aria-label={`Open guided help for ${title}`}
        >
          Help
        </Button>
        <IconButton
          label={`Dismiss ${title} guide`}
          size="sm"
          onClick={() => dismissContextualNote(guidanceId)}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </IconButton>
      </div>
    </aside>
  );
};
