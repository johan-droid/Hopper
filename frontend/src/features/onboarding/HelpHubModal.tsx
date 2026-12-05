import React, { useState } from 'react';
import { Dialog } from '../../components/ui/Dialog';
import { Badge, Button } from '../../components/ui/primitives';
import { CheckCircle2, Compass, Play, RotateCcw } from 'lucide-react';
import { useOnboarding } from './OnboardingProvider';
import { GUIDANCE_IDS, TOUR_DEFINITIONS } from './tourDefinitions';

export const HelpHubModal: React.FC = () => {
  const {
    helpOpen,
    setHelpOpen,
    startTour,
    reopenChecklist,
    checklistDismissed,
    autoTipsDisabled,
    toggleAutoTips,
    resetAllOnboarding,
    getRecord,
  } = useOnboarding();

  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const tours = Object.values(TOUR_DEFINITIONS);

  const handleReset = async () => {
    setResetBusy(true);
    try {
      await resetAllOnboarding();
      setConfirmReset(false);
      setHelpOpen(false);
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <Dialog
      open={helpOpen}
      onClose={() => {
        setConfirmReset(false);
        setHelpOpen(false);
      }}
      title="Help & Guided Onboarding"
      description="Restart product tours, reopen your getting-started checklist, or manage guidance preferences."
      className="max-w-xl"
    >
      <div className="space-y-4" data-testid="help-hub-modal">
        {/* Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => startTour(GUIDANCE_IDS.workspaceTour, { isManual: true })}
          >
            <Play className="h-3.5 w-3.5" aria-hidden />
            Restart guided tour
          </Button>
          {checklistDismissed ? (
            <Button size="sm" variant="secondary" onClick={reopenChecklist}>
              <Compass className="h-3.5 w-3.5" aria-hidden />
              Reopen checklist
            </Button>
          ) : null}
        </div>

        {/* Product Tours List */}
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-eyebrow text-ink-faint">
            Interactive product tours
          </p>
          <ul className="divide-y divide-hairline rounded-md border border-hairline">
            {tours.map((tour) => {
              const rec = getRecord(tour.guidanceId);
              const status = rec?.lifecycle_status ?? 'not_seen';
              return (
                <li
                  key={tour.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-medium text-ink">{tour.title}</p>
                      {status === 'completed' ? (
                        <Badge tone="success">
                          <CheckCircle2 className="h-3 w-3" aria-hidden />
                          Completed
                        </Badge>
                      ) : status === 'skipped' ? (
                        <Badge tone="neutral">Skipped</Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-ink-muted">{tour.subtitle}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => startTour(tour.id, { isManual: true })}
                  >
                    {status === 'completed' ? 'Replay' : 'Start'}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Preferences & Safe Reset */}
        <div className="space-y-2.5 border-t border-hairline pt-3">
          <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-ink-secondary">
            <span>Disable automatic feature tips (manual tours stay available)</span>
            <input
              type="checkbox"
              checked={autoTipsDisabled}
              onChange={(e) => toggleAutoTips(e.target.checked)}
              className="h-4 w-4 accent-cyan-500"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-ink-muted">
              Resetting onboarding clears only guidance prompts, never repositories or diagnoses.
            </span>
            {!confirmReset ? (
              <Button size="sm" variant="ghost" onClick={() => setConfirmReset(true)}>
                <RotateCcw className="h-3 w-3" aria-hidden />
                Reset onboarding
              </Button>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="danger" loading={resetBusy} onClick={() => void handleReset()}>
                  Confirm reset
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
};
