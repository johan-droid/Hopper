import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  FolderGit2,
  LayoutDashboard,
  ListTree,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { Button, IconButton } from '../../components/ui/primitives';
import { HopperMark } from '../marketing/brand';
import { ROUTES } from '../../lib/routes';
import { cn } from '../../lib/cn';
import { api } from '../../api/client';
import { queryKeys, useDiagnosisHistoryQuery, useRepositoriesQuery } from '../../api/hooks';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { useOnboarding } from './OnboardingProvider';

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PADDING = 8;
const POPOVER_WIDTH = 380;
const POPOVER_GAP = 12;

export function computePopoverPosition(
  rect: TargetRect | null,
  viewport: { width: number; height: number },
  popoverHeight = 220,
  preferred: 'top' | 'bottom' | 'left' | 'right' | 'auto' = 'auto'
): { top: number; left: number; isMobile: boolean } {
  const isMobile = viewport.width < 640;
  if (isMobile || !rect) {
    return {
      top: Math.max(16, Math.round((viewport.height - popoverHeight) / 2)),
      left: Math.max(16, Math.round((viewport.width - Math.min(POPOVER_WIDTH, viewport.width - 32)) / 2)),
      isMobile,
    };
  }

  const maxLeft = viewport.width - POPOVER_WIDTH - 16;
  const maxTop = viewport.height - popoverHeight - 16;

  const tryPlace = (dir: 'bottom' | 'top' | 'right' | 'left') => {
    if (dir === 'bottom' && rect.top + rect.height + POPOVER_GAP + popoverHeight <= viewport.height - 12) {
      return {
        top: rect.top + rect.height + POPOVER_GAP,
        left: Math.min(Math.max(16, rect.left), maxLeft),
      };
    }
    if (dir === 'top' && rect.top - POPOVER_GAP - popoverHeight >= 12) {
      return {
        top: rect.top - POPOVER_GAP - popoverHeight,
        left: Math.min(Math.max(16, rect.left), maxLeft),
      };
    }
    if (dir === 'right' && rect.left + rect.width + POPOVER_GAP + POPOVER_WIDTH <= viewport.width - 12) {
      return {
        top: Math.min(Math.max(16, rect.top), maxTop),
        left: rect.left + rect.width + POPOVER_GAP,
      };
    }
    if (dir === 'left' && rect.left - POPOVER_GAP - POPOVER_WIDTH >= 12) {
      return {
        top: Math.min(Math.max(16, rect.top), maxTop),
        left: rect.left - POPOVER_GAP - POPOVER_WIDTH,
      };
    }
    return null;
  };

  const order: Array<'bottom' | 'top' | 'right' | 'left'> =
    preferred === 'auto'
      ? ['bottom', 'right', 'top', 'left']
      : [preferred, 'bottom', 'top', 'right', 'left'];

  for (const dir of order) {
    const placed = tryPlace(dir);
    if (placed) return { ...placed, isMobile: false };
  }

  return {
    top: Math.min(Math.max(16, rect.top + rect.height + POPOVER_GAP), maxTop),
    left: Math.min(Math.max(16, rect.left), maxLeft),
    isMobile: false,
  };
}

/**
 * Completion next action derived from real workspace records. Rendered only on
 * the completion step, so no extra queries run during the rest of the tour.
 */
function TourCompletionActions({
  onFinish,
  onRestart,
}: {
  onFinish: (navigateTo?: string) => void;
  onRestart: () => void;
}) {
  const { workspaceId } = useWorkspace();
  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const diagnosesQuery = useDiagnosisHistoryQuery(workspaceId);
  const repositories = repositoriesQuery.data?.repositories ?? [];
  const sampled = repositories.slice(0, 8);
  const failureQueries = useQueries({
    queries: sampled.map((repository) => ({
      queryKey: queryKeys.repoFailures(repository.id),
      queryFn: () => api.getRepositoryFailures(repository.id),
      staleTime: 30_000,
      retry: 1,
    })),
  });

  const failures = failureQueries.flatMap((query) => query.data?.failures ?? []);
  const diagnoses = diagnosesQuery.data?.diagnoses ?? [];
  const loading =
    repositoriesQuery.isLoading ||
    diagnosesQuery.isLoading ||
    failureQueries.some((query) => query.isLoading);

  const signature = diagnoses.find((diagnosis) => Boolean(diagnosis.signatureHash))?.signatureHash ?? null;

  let primary = {
    label: 'Explore pipeline activity',
    to: ROUTES.activity as string,
    description: 'No failures recorded yet. Pipeline Activity lists runs as webhooks deliver them.',
  };
  if (repositories.length === 0) {
    primary = {
      label: 'Connect a repository',
      to: ROUTES.repositories,
      description: 'No repository is connected yet. Start by syncing repositories into this workspace.',
    };
  } else if (failures.length > 0) {
    primary = {
      label: 'Open failure investigation',
      to: signature ? ROUTES.investigation(signature) : ROUTES.activity,
      description: `${failures.length} recorded failure${failures.length === 1 ? '' : 's'} ready to inspect.`,
    };
  } else if (diagnoses.length > 0) {
    primary = {
      label: 'Review diagnosis history',
      to: signature ? ROUTES.investigation(signature) : ROUTES.diagnoses,
      description: `${diagnoses.length} stored diagnosis${diagnoses.length === 1 ? '' : 'es'} in this workspace.`,
    };
  }

  return (
    <div className="mt-3 space-y-2" data-testid="tour-completion-actions">
      {loading ? (
        <p role="status" className="text-[11px] text-ink-muted">
          Checking your workspace activity…
        </p>
      ) : (
        <>
          <Button
            variant="primary"
            size="sm"
            data-testid="tour-next-action"
            onClick={() => onFinish(primary.to)}
          >
            {primary.label}
            <ArrowRight className="h-3 w-3" aria-hidden />
          </Button>
          <p className="text-[11px] leading-relaxed text-ink-muted">{primary.description}</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => onFinish(ROUTES.overview)}>
          <LayoutDashboard className="h-3.5 w-3.5" aria-hidden />
          Explore dashboard
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onFinish(ROUTES.repositories)}>
          <FolderGit2 className="h-3.5 w-3.5" aria-hidden />
          Go to repositories
        </Button>
        <Button variant="ghost" size="sm" onClick={onRestart}>
          <RotateCcw className="h-3 w-3" aria-hidden />
          Restart tour
        </Button>
      </div>
    </div>
  );
}

/** Fraction of a chapter completed by the current step index (0..1). */
export function computeChapterProgress(
  chapter: { startIndex: number; endIndex: number },
  stepIndex: number
): number {
  if (stepIndex >= chapter.endIndex) return 1;
  if (stepIndex < chapter.startIndex) return 0;
  const size = chapter.endIndex - chapter.startIndex + 1;
  return (stepIndex - chapter.startIndex + 1) / size;
}

export const TourSpotlightOverlay: React.FC = () => {
  const {
    activeTour,
    activeStep,
    activeStepIndex,
    chapters,
    activeChapterIndex,
    enteredViaUpgrade,
    nextStep,
    prevStep,
    goToChapter,
    skipChapter,
    closeTour,
    finishTour,
    startTour,
  } = useOnboarding();
  const [checkpointChoice, setCheckpointChoice] = useState<number | 'skipped' | null>(null);
  const [chapterNavOpen, setChapterNavOpen] = useState(false);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');
  const prevStepIndexRef = useRef<number>(-1);

  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const [popoverHeight, setPopoverHeight] = useState(220);
  const popoverRef = useRef<HTMLDivElement>(null);
  const chapterSheetRef = useRef<HTMLDivElement>(null);
  const chaptersButtonRef = useRef<HTMLButtonElement>(null);

  const closeChapterNav = React.useCallback(() => {
    setChapterNavOpen(false);
    window.setTimeout(() => chaptersButtonRef.current?.focus(), 0);
  }, []);

  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Reset the optional checkpoint answer and close the chapter navigator on step change.
  useEffect(() => {
    setCheckpointChoice(null);
    setChapterNavOpen(false);
  }, [activeStep?.id]);

  // Move focus into the chapter sheet when it opens so the rest of the card can
  // be marked inert without stranding keyboard focus.
  useEffect(() => {
    if (!chapterNavOpen) return;
    const timer = window.setTimeout(() => {
      const first = chapterSheetRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      );
      first?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [chapterNavOpen]);

  // Direction-aware content transitions: compare against the previously rendered step.
  useEffect(() => {
    if (activeStepIndex < 0) return;
    setDirection(
      prevStepIndexRef.current < 0 || activeStepIndex >= prevStepIndexRef.current
        ? 'forward'
        : 'backward'
    );
    prevStepIndexRef.current = activeStepIndex;
  }, [activeStepIndex]);

  // Measure target element whenever step changes, viewport resizes, or page scrolls
  useEffect(() => {
    if (!activeTour || !activeStep || activeStep.kind === 'completion') {
      setTargetRect(null);
      return;
    }

    let rafId = 0;
    let retryTimer: number | null = null;
    const settleTimers: number[] = [];
    let attempts = 0;
    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;

    const measure = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      const el = document.querySelector(`[data-tour="${activeStep.target}"]`) as HTMLElement | null;
      if (el) {
        const r = el.getBoundingClientRect();
        const isVisibleInViewport =
          (r.width > 0 || r.height > 0) &&
          r.right > 0 &&
          r.left < window.innerWidth &&
          r.bottom > 0 &&
          r.top < window.innerHeight;
        if (isVisibleInViewport) {
          const top = Math.max(0, r.top - PADDING);
          const left = Math.max(0, r.left - PADDING);
          const right = Math.min(window.innerWidth, r.right + PADDING);
          const bottom = Math.min(window.innerHeight, r.bottom + PADDING);
          setTargetRect({
            top,
            left,
            width: Math.max(0, right - left),
            height: Math.max(0, bottom - top),
          });
          return true;
        }
      }
      setTargetRect(null);
      return false;
    };

    const locateAndScroll = () => {
      const el = document.querySelector(`[data-tour="${activeStep.target}"]`) as HTMLElement | null;
      if (el) {
        mutationObserver?.disconnect();
        mutationObserver = null;
        if (retryTimer !== null) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
        const rect = el.getBoundingClientRect();
        const isAlreadyInView =
          (rect.width > 0 || rect.height > 0) &&
          rect.top >= 16 &&
          rect.left >= 0 &&
          rect.bottom <= window.innerHeight - 16 &&
          rect.right <= window.innerWidth;
        if (!isAlreadyInView && typeof el.scrollIntoView === 'function') {
          // Snap immediately so target geometry and floating popover coordinates
          // settle on frame 1 instead of drifting beneath clicks during smooth scroll.
          el.scrollIntoView({
            behavior: 'auto',
            block: 'center',
            inline: 'nearest',
          });
        }
        const measured = measure();
        if (!measured || (!isAlreadyInView && !reducedMotion)) {
          settleTimers.push(
            window.setTimeout(() => {
              if (!measure() && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
                measure();
              }
            }, 60)
          );
          settleTimers.push(
            window.setTimeout(() => {
              if (!measure() && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
              }
              measure();
            }, 180)
          );
          settleTimers.push(window.setTimeout(measure, 360));
        }
        if (typeof ResizeObserver === 'function' && !resizeObserver) {
          resizeObserver = new ResizeObserver(() => measure());
          resizeObserver.observe(el);
        }
      } else if (attempts < 30) {
        if (attempts === 0) setTargetRect(null);
        attempts += 1;
        if (typeof MutationObserver === 'function' && !mutationObserver && document.body) {
          mutationObserver = new MutationObserver(() => {
            if (document.querySelector(`[data-tour="${activeStep.target}"]`)) {
              locateAndScroll();
            }
          });
          mutationObserver.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-tour'],
          });
        }
        retryTimer = window.setTimeout(locateAndScroll, 40);
      } else {
        mutationObserver?.disconnect();
        mutationObserver = null;
        setTargetRect(null);
      }
    };

    locateAndScroll();

    const recenterIfNeeded = () => {
      // After a viewport resize, keep the highlighted element inside the
      // viewport so the spotlight never lingers half off-screen. Deliberately
      // not applied on user scroll, which must stay free.
      const el = activeStep
        ? (document.querySelector(`[data-tour="${activeStep.target}"]`) as HTMLElement | null)
        : null;
      if (el) {
        const r = el.getBoundingClientRect();
        const margin = 8;
        const outside =
          r.top < margin ||
          r.left < margin ||
          r.right > window.innerWidth - margin ||
          r.bottom > window.innerHeight - margin;
        if (outside && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
        }
      }
    };

    const onViewportChange = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        measure();
      });
    };

    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        recenterIfNeeded();
        measure();
      });
    };

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });

    return () => {
      cancelAnimationFrame(rafId);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      for (const timer of settleTimers) window.clearTimeout(timer);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onViewportChange, { capture: true });
    };
  }, [activeTour, activeStep, reducedMotion]);

  // Move focus into the tour popover when it opens and restore on close
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!activeTour) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      popoverRef.current?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      previouslyFocusedRef.current?.focus({ preventScroll: true });
    };
  }, [activeTour]);

  // Measure popover height after render to prevent bottom clipping
  useLayoutEffect(() => {
    if (!popoverRef.current) return;
    const h = popoverRef.current.getBoundingClientRect().height;
    if (h > 0 && Math.abs(h - popoverHeight) > 4) {
      setPopoverHeight(h);
    }
  }, [activeStep, popoverHeight, checkpointChoice]);

  // Keyboard handling (Escape closes the chapter navigator first, then the tour;
  // ArrowRight/ArrowLeft navigates when not typing)
  useEffect(() => {
    if (!activeTour || !activeStep) return;

    const onKeyDown = (event: KeyboardEvent) => {
      // The spotlight backdrop is deliberately non-blocking, so other overlays
      // (command palette, dropdowns, modals) can open while the tour runs.
      // Escape must close that layer first, never the tour underneath — but
      // arrow navigation stays global so the tour remains keyboard-reachable
      // even while a closing dialog still holds focus.
      if (event.key === 'Escape') {
        const popoverEl = popoverRef.current;
        if (popoverEl && document.activeElement instanceof Node) {
          const otherLayerOwnsFocus = Array.from(
            document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')
          ).some((el) => el !== popoverEl && el.contains(document.activeElement));
          if (otherLayerOwnsFocus) return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (chapterNavOpen) {
          closeChapterNav();
          return;
        }
        closeTour();
        return;
      }
      if (isTypingTarget(event.target)) return;
      if (event.key === 'ArrowRight' && activeStep.kind !== 'completion') {
        event.preventDefault();
        nextStep();
      } else if (event.key === 'ArrowLeft' && activeStepIndex > 0) {
        event.preventDefault();
        prevStep();
      } else if (event.key === 'Tab' && popoverRef.current) {
        const focusScope = chapterNavOpen ? chapterSheetRef.current : popoverRef.current;
        if (!focusScope) return;
        const focusables = Array.from(
          focusScope.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === popoverRef.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [
    activeTour,
    activeStep,
    activeStepIndex,
    chapterNavOpen,
    closeChapterNav,
    closeTour,
    nextStep,
    prevStep,
  ]);

  const activeChapter = activeChapterIndex >= 0 ? chapters[activeChapterIndex] : null;
  const chapterProgress = useMemo(
    () => chapters.map((range) => computeChapterProgress(range, activeStepIndex)),
    [chapters, activeStepIndex]
  );

  if (!activeTour || !activeStep) return null;

  const totalSteps = activeTour.steps.length;
  const isFirst = activeStepIndex === 0;
  const isLast = activeStepIndex + 1 >= totalSteps;
  const isCompletion = activeStep.kind === 'completion';
  const hasChapters = chapters.length > 1;
  const progressPct = Math.round(((activeStepIndex + 1) / totalSteps) * 100);
  const pos = computePopoverPosition(
    isCompletion ? null : targetRect,
    viewport,
    popoverHeight,
    activeStep.placement ?? 'auto'
  );

  const contentDirectionClass = reducedMotion
    ? 'tour-fade-in'
    : direction === 'forward'
      ? 'tour-content-forward'
      : 'tour-content-backward';
  const isNewInVersion =
    enteredViaUpgrade &&
    typeof activeStep.introducedIn === 'number' &&
    activeStep.introducedIn === activeTour.guidanceVersion;

  return (
    <div className="pointer-events-none fixed inset-0 z-layer-modal" data-testid="tour-overlay">
      {/* 4-pane dim backdrop. The dimmed region stays visually clear of the
          target and deliberately does not block clicks: users can keep
          interacting with the rest of the app while the tour is open. */}
      {targetRect && !isCompletion ? (
        <>
          <div
            className={`pointer-events-none fixed inset-x-0 top-0 bg-canvas/75 tour-fade-in`}
            style={{ height: Math.max(0, targetRect.top) }}
            aria-hidden
          />
          <div
            className={`pointer-events-none fixed left-0 bg-canvas/75 tour-fade-in`}
            style={{
              top: targetRect.top,
              height: targetRect.height,
              width: Math.max(0, targetRect.left),
            }}
            aria-hidden
          />
          <div
            className={`pointer-events-none fixed right-0 bg-canvas/75 tour-fade-in`}
            style={{
              top: targetRect.top,
              height: targetRect.height,
              left: targetRect.left + targetRect.width,
            }}
            aria-hidden
          />
          <div
            className={`pointer-events-none fixed inset-x-0 bottom-0 bg-canvas/75 tour-fade-in`}
            style={{ top: targetRect.top + targetRect.height }}
            aria-hidden
          />
          {/* Spotlight ring: reveals with a fade, pulses twice, then rests */}
          <div
            data-testid="tour-spotlight"
            className={cn(
              'pointer-events-none fixed rounded-lg border-2 border-accent shadow-glow-accent',
              reducedMotion
                ? 'transition-opacity duration-fast ease-standard'
                : 'transition-[top,left,width,height,opacity] duration-panel ease-enter tour-spotlight-pulse'
            )}
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
            }}
            aria-hidden
          />
        </>
      ) : (
        <div
          className="pointer-events-auto fixed inset-0 bg-canvas/75 tour-fade-in"
          onClick={closeTour}
          aria-hidden
        />
      )}

      {/* Floating Tour Callout (Desktop/Tablet) or Bottom Sheet (Mobile) */}
      <div
        ref={popoverRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-step-title"
        aria-describedby="tour-step-body"
        data-testid={isCompletion ? 'tour-completion-card' : 'tour-popover'}
        style={
          pos.isMobile
            ? undefined
            : {
                top: pos.top,
                left: pos.left,
                width: POPOVER_WIDTH,
              }
        }
        className={cn(
          'tour-panel-enter surface-floating pointer-events-auto fixed z-layer-modal flex max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-xl',
          pos.isMobile && 'inset-x-3 bottom-3'
        )}
      >
        {/* Step-change announcements for screen readers */}
        <p className="sr-only" role="status" aria-live="polite" data-testid="tour-announcer">
          {hasChapters && activeChapter && !isCompletion
            ? `Chapter ${activeChapterIndex + 1} of ${chapters.length}: ${activeChapter.chapter.title}. `
            : ''}
          Step {activeStepIndex + 1} of {totalSteps}: {activeStep.title}
        </p>

        <div
          className={cn('flex min-h-0 flex-1 flex-col', chapterNavOpen && 'invisible')}
          inert={chapterNavOpen || undefined}
          aria-hidden={chapterNavOpen || undefined}
        >
          {/* Header */}
          <div className="shrink-0 px-4 pb-1 pt-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {isCompletion ? (
                  <span className="hop-brand-tile mb-2 flex h-8 w-8 items-center justify-center rounded-lg">
                    <HopperMark variant="dark" className="hidden h-4 w-5 dark:block" />
                    <HopperMark variant="light" className="block h-4 w-5 dark:hidden" />
                  </span>
                ) : null}
                <p className="inline-flex max-w-full items-start gap-1.5 rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-[11px] font-medium leading-snug text-accent">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                  <span>
                    {hasChapters && activeChapter && !isCompletion
                      ? `Chapter ${activeChapterIndex + 1} of ${chapters.length} · ${activeChapter.chapter.title}`
                      : activeTour.title}
                  </span>
                </p>
                <h3
                  id="tour-step-title"
                  className="mt-1.5 text-base font-semibold leading-snug text-ink"
                >
                  {activeStep.title}
                </h3>
              </div>
              <IconButton label="Exit tour" size="sm" onClick={closeTour} className="shrink-0">
                <X className="h-3.5 w-3.5" aria-hidden />
              </IconButton>
            </div>

            {/* Progress: per-chapter segments on multi-chapter tours, single bar otherwise */}
            <div className="mt-3" data-testid="tour-progress">
              <div className="flex items-center justify-between text-[11px] font-medium text-ink-muted">
                <span data-testid="tour-step-counter" className="tabular-nums">
                  Step {activeStepIndex + 1} of {totalSteps}
                </span>
                <span className="tabular-nums">{progressPct}%</span>
              </div>
              {hasChapters ? (
                <div className="mt-1 flex w-full gap-1" aria-label="Tour progress by chapter">
                  {chapters.map((range, index) => {
                    const fill = chapterProgress[index];
                    const state = fill >= 1 ? 'done' : fill > 0 ? 'current' : 'todo';
                    return (
                      <button
                        key={range.chapter.id}
                        type="button"
                        data-testid="tour-chapter-segment"
                        data-chapter-state={state}
                        onClick={() => goToChapter(index)}
                        title={range.chapter.title}
                        aria-label={`Chapter ${index + 1}: ${range.chapter.title}${
                          state === 'done'
                            ? ' (completed)'
                            : state === 'current'
                              ? ' (current)'
                              : ''
                        }`}
                        className="group relative h-6 flex-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-inset">
                          <span
                            className={cn(
                              'absolute inset-y-0 left-0 w-full origin-left rounded-full bg-accent',
                              reducedMotion ? '' : 'transition-transform duration-panel ease-standard'
                            )}
                            style={{ transform: `scaleX(${fill})` }}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-inset">
                  <div
                    className={
                      reducedMotion
                        ? 'h-full w-full origin-left rounded-full bg-accent'
                        : 'h-full w-full origin-left rounded-full bg-accent transition-transform duration-panel ease-standard'
                    }
                    style={{ transform: `scaleX(${progressPct / 100})` }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Direction-aware animated step content */}
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            <div key={activeStep.id} className={contentDirectionClass}>
              {isNewInVersion ? (
                <span
                  className="mb-2 inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-accent"
                  data-testid="tour-new-badge"
                >
                  New in this tour
                </span>
              ) : null}

              <p id="tour-step-body" className="text-[13px] leading-relaxed text-ink-secondary">
                {activeStep.body}
              </p>

              {activeStep.example ? (
                <div
                  className="mt-3 rounded-md border border-hairline bg-inset px-3 py-2"
                  data-testid="tour-step-example"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    Example
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                    {activeStep.example}
                  </p>
                </div>
              ) : null}

              {activeStep.action && !isCompletion ? (
                <div
                  className="mt-2.5 flex items-start gap-2 rounded-md border border-accent/30 bg-accent/10 px-3 py-2"
                  data-testid="tour-step-action"
                >
                  <span className="shrink-0 text-xs font-semibold text-accent">Try it:</span>
                  <span className="text-xs leading-relaxed text-ink">{activeStep.action}</span>
                </div>
              ) : null}
            </div>

            {!targetRect && !isCompletion && activeStep.missingTargetHint ? (
              <p
                className="mt-3 rounded-md border border-hairline bg-inset px-3 py-2 text-xs text-ink-muted"
                role="status"
              >
                {activeStep.missingTargetHint}
              </p>
            ) : null}

            {!isCompletion && activeStep.checkpoint ? (
              <div
                className="mt-3 rounded-md border border-hairline bg-inset px-3 py-2.5"
                data-testid="tour-checkpoint"
              >
                <p className="text-[11px] font-medium text-ink">Quick check (optional)</p>
                <p className="mt-1 text-xs text-ink-secondary">{activeStep.checkpoint.prompt}</p>
                {checkpointChoice !== 'skipped' ? (
                  <div
                    className="mt-2 flex flex-col gap-1.5"
                    role="group"
                    aria-label="Checkpoint answers"
                  >
                    {activeStep.checkpoint.options.map((option, index) => {
                      const chosen = checkpointChoice === index;
                      const correct = index === activeStep.checkpoint!.correctIndex;
                      return (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={chosen}
                          onClick={() => setCheckpointChoice(index)}
                          className={cn(
                            'rounded border px-2.5 py-1.5 text-left text-xs transition-colors duration-fast',
                            chosen
                              ? correct
                                ? 'border-success/60 bg-success/10 text-ink'
                                : 'border-danger/60 bg-danger/10 text-ink'
                              : 'border-hairline bg-raised text-ink-secondary hover:border-ink-muted/50 hover:text-ink'
                          )}
                        >
                          {option}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-ink-muted">Checkpoint skipped.</p>
                )}
                {checkpointChoice !== null && checkpointChoice !== 'skipped' ? (
                  <p
                    role="status"
                    className={cn(
                      'mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed',
                      checkpointChoice === activeStep.checkpoint.correctIndex
                        ? 'text-success'
                        : 'text-warning'
                    )}
                  >
                    {checkpointChoice === activeStep.checkpoint.correctIndex ? (
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                    ) : (
                      <XCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                    )}
                    <span>
                      {checkpointChoice === activeStep.checkpoint.correctIndex
                        ? 'Correct. '
                        : 'Not quite. '}
                      {activeStep.checkpoint.explanation}
                    </span>
                  </p>
                ) : null}
                {checkpointChoice !== 'skipped' ? (
                  <button
                    type="button"
                    data-testid="tour-checkpoint-skip"
                    onClick={() => setCheckpointChoice('skipped')}
                    className="mt-2 text-[11px] text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Skip checkpoint
                  </button>
                ) : null}
              </div>
            ) : null}

            {isCompletion ? (
              <TourCompletionActions
                onFinish={finishTour}
                onRestart={() => startTour(activeTour.id, { isManual: true, startAt: 0 })}
              />
            ) : null}
          </div>

          {/* Footer: quiet utilities above full-width primary navigation */}
          <div className="flex shrink-0 flex-col gap-2 border-t border-hairline bg-raised/40 px-3 py-3">
            <div className="flex flex-wrap items-center gap-1">
              {!isCompletion ? (
                <>
                  <Button variant="ghost" size="sm" onClick={closeTour} className="h-7 px-2">
                    Exit
                  </Button>
                  {hasChapters ? (
                    <Button
                      ref={chaptersButtonRef}
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        chapterNavOpen ? closeChapterNav() : setChapterNavOpen(true)
                      }
                      aria-expanded={chapterNavOpen}
                      data-testid="tour-chapter-button"
                      className="h-7 px-2"
                    >
                      <ListTree className="h-3 w-3" aria-hidden />
                      Chapters
                    </Button>
                  ) : null}
                  {hasChapters && activeChapterIndex < chapters.length - 1 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={skipChapter}
                      data-testid="tour-skip-chapter"
                      className="h-7 px-2"
                    >
                      Skip chapter
                    </Button>
                  ) : null}
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-1 text-xs font-medium text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  Tour complete
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={prevStep}
                disabled={isFirst}
                className="min-w-0 flex-1"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden />
                Previous
              </Button>
              {isLast ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => finishTour()}
                  className="min-w-0 flex-1"
                >
                  <Check className="h-3 w-3" aria-hidden />
                  Finish tour
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={nextStep}
                  className="min-w-0 flex-1"
                >
                  Next
                  <ArrowRight className="h-3 w-3" aria-hidden />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Chapter overview navigator */}
        {chapterNavOpen && hasChapters ? (
          <div
            ref={chapterSheetRef}
            className="absolute inset-0 z-20 flex flex-col bg-overlay"
            data-testid="tour-chapter-overview"
            role="group"
            aria-label="Chapter overview"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">Tour chapters</p>
                <p className="text-[11px] text-ink-muted">
                  {chapters.length} chapters · {totalSteps} steps
                </p>
              </div>
              <IconButton
                label="Close chapter overview"
                size="sm"
                onClick={closeChapterNav}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </IconButton>
            </div>
            <ol
              className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3"
              data-testid="tour-chapter-list"
            >
              {chapters.map((range, index) => {
                const state =
                  index < activeChapterIndex ? 'done' : index === activeChapterIndex ? 'current' : 'todo';
                const stepCount = range.endIndex - range.startIndex + 1;
                return (
                  <li key={range.chapter.id}>
                    <button
                      type="button"
                      onClick={() => {
                        goToChapter(index);
                        setChapterNavOpen(false);
                        window.setTimeout(() => popoverRef.current?.focus(), 0);
                      }}
                      data-testid="tour-chapter-item"
                      aria-current={state === 'current' ? 'step' : undefined}
                      className={cn(
                        'flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left text-xs transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                        state === 'current'
                          ? 'border-accent/50 bg-accent/10 text-ink'
                          : 'border-transparent text-ink-secondary hover:border-hairline hover:bg-inset hover:text-ink'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold tabular-nums',
                          state === 'done'
                            ? 'border-success/50 bg-success/10 text-success'
                            : state === 'current'
                              ? 'border-accent/60 bg-accent/15 text-accent'
                              : 'border-hairline text-ink-muted'
                        )}
                      >
                        {state === 'done' ? <Check className="h-3 w-3" aria-hidden /> : index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-ink">
                            {range.chapter.title}
                          </span>
                          {state === 'current' ? (
                            <span className="rounded-full border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                              Current
                            </span>
                          ) : state === 'done' ? (
                            <span className="rounded-full border border-success/40 bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">
                              Completed
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-ink-muted">
                          {stepCount} step{stepCount === 1 ? '' : 's'} · {range.chapter.summary}
                        </span>
                      </span>
                      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="shrink-0 border-t border-hairline px-4 py-2.5 text-[11px] leading-relaxed text-ink-muted">
              Jump to any chapter — your progress is saved. Use “Exit” to leave the tour; you can
              restart it anytime from Help or Settings.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
};
