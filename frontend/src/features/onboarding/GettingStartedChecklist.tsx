import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronDown, Circle, Compass, X } from 'lucide-react';
import { Badge, Button, Card, IconButton } from '../../components/ui/primitives';
import { MotionCollapsible } from '../../components/ui/motion';
import { cn } from '../../lib/cn';
import { ROUTES } from '../../lib/routes';
import { useSession } from '../auth/useSession';
import { useOnboarding } from './OnboardingProvider';
import { GUIDANCE_IDS } from './tourDefinitions';

export interface ChecklistTask {
  id: string;
  label: string;
  description: string;
  completed: boolean;
  actionLabel: string;
  onAction: () => void;
}

export interface GettingStartedChecklistProps {
  repositoryCount: number;
  failureCount: number;
  diagnosisCount: number;
  className?: string;
}

export const GettingStartedChecklist: React.FC<GettingStartedChecklistProps> = ({
  repositoryCount,
  failureCount,
  diagnosisCount,
  className,
}) => {
  const navigate = useNavigate();
  const { isAuthenticated } = useSession();
  const { checklistDismissed, dismissChecklist, getRecord, startTour } = useOnboarding();

  const workspaceTourDone = getRecord(GUIDANCE_IDS.workspaceTour)?.lifecycle_status === 'completed';
  const visitedReposDone =
    getRecord(GUIDANCE_IDS.visitedRepos)?.lifecycle_status === 'completed' ||
    getRecord(GUIDANCE_IDS.githubSetup)?.lifecycle_status === 'completed';
  const openedFailureDone =
    getRecord(GUIDANCE_IDS.openedFailure)?.lifecycle_status === 'completed' ||
    getRecord(GUIDANCE_IDS.understandFailures)?.lifecycle_status === 'completed';
  const firstDiagnosisDone =
    diagnosisCount > 0 ||
    getRecord(GUIDANCE_IDS.completedDiagnosis)?.lifecycle_status === 'completed';

  const tasks: ChecklistTask[] = [
    {
      id: 'workspace',
      label: 'Understand your Hopper workspace',
      description: 'Complete the workspace overview tour.',
      completed: workspaceTourDone,
      actionLabel: workspaceTourDone ? 'Review tour' : 'Start tour',
      onAction: () => startTour(GUIDANCE_IDS.workspaceTour, { isManual: true }),
    },
    {
      id: 'github',
      label: 'Connect GitHub',
      description: 'Authenticate your GitHub account with minimal OAuth scopes.',
      completed: isAuthenticated,
      actionLabel: isAuthenticated ? 'Integrations' : 'Connect',
      onAction: () => navigate(ROUTES.integrations),
    },
    {
      id: 'sync-repos',
      label: 'Synchronize repositories',
      description: 'Sync your GitHub organizations and repositories into this workspace.',
      completed: repositoryCount > 0,
      actionLabel: 'Sync repos',
      onAction: () => startTour(GUIDANCE_IDS.githubSetup, { isManual: true }),
    },
    {
      id: 'explore-repos',
      label: 'Explore your repositories',
      description: 'Inspect connected repositories, default branches, and workspace linkage.',
      completed: repositoryCount > 0 && visitedReposDone,
      actionLabel: 'Open repos',
      onAction: () => navigate(ROUTES.repositories),
    },
    {
      id: 'open-failure',
      label: 'Open a recorded CI failure',
      description:
        failureCount > 0
          ? 'Inspect a failed workflow run and its normalized signature.'
          : 'Learn how Hopper groups workflow failures and flakiness signals.',
      completed: openedFailureDone,
      actionLabel: 'View activity',
      onAction: () => startTour(GUIDANCE_IDS.understandFailures, { isManual: true }),
    },
    {
      id: 'first-diagnosis',
      label: 'Complete your first diagnosis',
      description: 'Run an ad-hoc or webhook diagnosis to inspect root-cause evidence.',
      completed: firstDiagnosisDone,
      actionLabel: 'Diagnose',
      onAction: () => startTour(GUIDANCE_IDS.firstDiagnosis, { isManual: true }),
    },
  ];

  const completedCount = tasks.filter((t) => t.completed).length;
  const allComplete = completedCount === tasks.length;
  const nextTask = tasks.find((task) => !task.completed);
  const [open, setOpen] = React.useState(false);

  if (checklistDismissed) return null;

  return (
    <Card
      className={cn('overflow-hidden', className)}
      data-testid="getting-started-checklist"
      data-tour="getting-started-checklist"
    >
      <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold tracking-[-0.01em] text-ink">
            <Compass className="h-4 w-4 shrink-0 text-accent" aria-hidden />
            <span>Getting started with Hopper</span>
            <Badge tone={allComplete ? 'success' : 'accent'}>
              {completedCount} / {tasks.length}
            </Badge>
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            {allComplete
              ? 'All onboarding steps completed.'
              : open
                ? 'Tasks update automatically as you complete real workspace setup and diagnostic steps.'
                : nextTask
                  ? `Next: ${nextTask.label}`
                  : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            label={open ? 'Collapse getting started checklist' : 'Expand getting started checklist'}
            size="sm"
            aria-expanded={open}
            aria-controls="getting-started-tasks"
            onClick={() => setOpen((current) => !current)}
          >
            <ChevronDown
              className={cn('h-3.5 w-3.5 transition-transform duration-fast ease-standard', open && 'rotate-180')}
              aria-hidden
            />
          </IconButton>
          <IconButton label="Dismiss getting started checklist" size="sm" onClick={dismissChecklist}>
            <X className="h-3.5 w-3.5" aria-hidden />
          </IconButton>
        </div>
      </div>

      <div className="px-5 pb-4">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-inset">
          <div
            className="h-full w-full origin-left rounded-full bg-accent transition-transform duration-panel ease-standard"
            style={{ transform: `scaleX(${completedCount / tasks.length})` }}
          />
        </div>

        <MotionCollapsible open={open} id="getting-started-tasks">
          <ul className="mt-3 divide-y divide-hairline rounded-md border border-hairline">
            {tasks.map((task) => (
              <li
                key={task.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 transition-colors duration-fast hover:bg-overlay/30"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  {task.completed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                  ) : (
                    <Circle className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-medium ${
                        task.completed ? 'text-ink-secondary line-through' : 'text-ink'
                      }`}
                    >
                      {task.label}
                    </p>
                    <p className="text-xs text-ink-muted">{task.description}</p>
                  </div>
                </div>
                <Button size="sm" variant={task.completed ? 'ghost' : 'secondary'} onClick={task.onAction}>
                  {task.actionLabel}
                </Button>
              </li>
            ))}
          </ul>

          {allComplete ? (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-success/30 bg-success/5 px-3 py-2 text-xs text-ink">
              <span>All onboarding steps completed. You can dismiss this checklist or reopen it from Help.</span>
              <Button size="sm" variant="ghost" onClick={dismissChecklist}>
                Dismiss
              </Button>
            </div>
          ) : null}
        </MotionCollapsible>

        <MotionCollapsible open={!open}>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-ink-muted">
              {completedCount} of {tasks.length} complete
            </p>
            <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
              Resume
            </Button>
          </div>
        </MotionCollapsible>
      </div>
    </Card>
  );
};
