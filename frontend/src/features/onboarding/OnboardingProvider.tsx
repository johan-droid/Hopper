import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { GuidanceLifecycleStatus, OnboardingStateRecord } from '../../api/schema';
import { shouldFetchWorkspaceOnboarding } from './quickStart';
import { useSession } from '../auth/useSession';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import {
  buildTransitionRecord,
  clearLocalOnboardingRecords,
  clearTourCheckpoint,
  evaluateGuidanceEligibility,
  loadLocalOnboardingRecords,
  loadTourCheckpoint,
  saveLocalOnboardingRecord,
  saveTourCheckpoint,
  SESSION_CAP_STORAGE_KEY,
  type GuidanceType,
  type TourCheckpoint,
} from './lifecycle';
import {
  computeChapterRanges,
  computeVersionUpgradeStartIndex,
  GUIDANCE_IDS,
  TOUR_DEFINITIONS,
  type TourChapter,
  type TourDefinition,
  type TourStep,
} from './tourDefinitions';

interface OnboardingContextValue {
  records: OnboardingStateRecord[];
  loading: boolean;
  welcomeOpen: boolean;
  helpOpen: boolean;
  activeTour: TourDefinition | null;
  activeStepIndex: number;
  activeStep: TourStep | null;
  /** Ordered chapter ranges for the active tour (empty when the tour has no chapters) */
  chapters: Array<{ chapter: TourChapter; startIndex: number; endIndex: number }>;
  /** Index into `chapters` for the step currently shown; -1 when inactive or out of range */
  activeChapterIndex: number;
  /** True only when the current tour session was auto-entered as a version upgrade */
  enteredViaUpgrade: boolean;
  checklistDismissed: boolean;
  autoTipsDisabled: boolean;
  checkpoint: TourCheckpoint | null;
  setHelpOpen: (open: boolean) => void;
  startTour: (
    tourId: string,
    options?: { isManual?: boolean; startAt?: number; viaUpgrade?: boolean }
  ) => void;
  goToStep: (stepIndex: number) => void;
  /** Jump to the first step of a chapter (by index into `chapters`) */
  goToChapter: (chapterIndex: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  /** Leave the current chapter: jump to the next chapter's first step, or the completion summary on the last chapter */
  skipChapter: () => void;
  skipTour: () => void;
  closeTour: () => void;
  finishTour: (navigateTo?: string) => void;
  dismissWelcome: (startTourAfter?: boolean) => void;
  dismissChecklist: () => void;
  reopenChecklist: () => void;
  dismissContextualNote: (guidanceId: string) => void;
  toggleAutoTips: (disabled: boolean) => void;
  recordMilestone: (guidanceId: string) => void;
  resetAllOnboarding: () => Promise<void>;
  getRecord: (guidanceId: string) => OnboardingStateRecord | undefined;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export const useOnboarding = (): OnboardingContextValue => {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error('useOnboarding must be used within <OnboardingProvider>');
  }
  return ctx;
};

function readSessionPromptCount(userId?: string | null): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_CAP_STORAGE_KEY}.${userId || 'anon'}`);
    return raw ? Number.parseInt(raw, 10) || 0 : 0;
  } catch {
    return 0;
  }
}

function incrementSessionPromptCount(userId?: string | null): number {
  const next = readSessionPromptCount(userId) + 1;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(`${SESSION_CAP_STORAGE_KEY}.${userId || 'anon'}`, String(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export const OnboardingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated, status: sessionStatus } = useSession();
  const { workspaceId, workspaces, loading: workspaceLoading } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();

  const [records, setRecords] = useState<OnboardingStateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [activeTourId, setActiveTourId] = useState<string | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [enteredViaUpgrade, setEnteredViaUpgrade] = useState(false);
  const versionUpgradeRef = useRef(false);
  const [checkpoint, setCheckpoint] = useState<TourCheckpoint | null>(() =>
    loadTourCheckpoint(user?.id ?? null)
  );
  const checkpointRestoredRef = useRef(false);
  const [sessionPrompts, setSessionPrompts] = useState<number>(() => readSessionPromptCount());

  const userId = user?.id ?? null;
  const isVerifiedMember = shouldFetchWorkspaceOnboarding({
    isAuthenticated: isAuthenticated && sessionStatus === 'authenticated',
    workspaceId,
    joinedWorkspaceIds: workspaces.map((workspace) => workspace.id),
  });

  useEffect(() => {
    setSessionPrompts(readSessionPromptCount(userId));
  }, [userId]);

  // Load persisted onboarding records (API first, versioned localStorage fallback)
  useEffect(() => {
    let cancelled = false;
    if (!isVerifiedMember) {
      setLoading(false);
      setRecords([]);
      return;
    }

    const controller = new AbortController();
    const local = loadLocalOnboardingRecords(userId, workspaceId);
    setRecords(local);
    setLoading(true);

    api
      .getOnboardingState(workspaceId, controller.signal)
      .then((res) => {
        if (cancelled) return;
        const map = new Map<string, OnboardingStateRecord>();
        for (const r of local) map.set(r.guidance_id, r);
        for (const r of res.records) {
          map.set(r.guidance_id, r);
          saveLocalOnboardingRecord(userId, r);
        }
        setRecords([...map.values()]);
      })
      .catch(() => {
        // Offline, 403, or stubbed API: gracefully retain local fallback records
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isVerifiedMember, sessionStatus, userId, workspaceId]);

  const persistTransition = useCallback(
    (params: {
      guidanceId: string;
      guidanceVersion: number;
      type: GuidanceType;
      scope: 'user' | 'workspace';
      status: GuidanceLifecycleStatus;
    }) => {
      const targetWorkspaceId = params.scope === 'workspace' ? workspaceId : null;
      setRecords((prev) => {
        const existing = prev.find((r) => r.guidance_id === params.guidanceId);
        const nextRecord = buildTransitionRecord({
          guidanceId: params.guidanceId,
          guidanceVersion: params.guidanceVersion,
          type: params.type,
          workspaceId: targetWorkspaceId,
          status: params.status,
          existing,
        });
        saveLocalOnboardingRecord(userId, nextRecord);
        const filtered = prev.filter((r) => r.guidance_id !== params.guidanceId);
        return [...filtered, nextRecord];
      });

      if (isAuthenticated && isVerifiedMember) {
        const existing = records.find((r) => r.guidance_id === params.guidanceId);
        const nextRecord = buildTransitionRecord({
          guidanceId: params.guidanceId,
          guidanceVersion: params.guidanceVersion,
          type: params.type,
          workspaceId: targetWorkspaceId,
          status: params.status,
          existing,
        });
        void api
          .upsertOnboardingState({
            workspaceId: targetWorkspaceId,
            guidanceId: nextRecord.guidance_id,
            guidanceVersion: nextRecord.guidance_version,
            lifecycleStatus: nextRecord.lifecycle_status,
            firstShownAt: nextRecord.first_shown_at ?? null,
            lastShownAt: nextRecord.last_shown_at ?? null,
            completedAt: nextRecord.completed_at ?? null,
            dismissedAt: nextRecord.dismissed_at ?? null,
            expiresAt: nextRecord.expires_at ?? null,
          })
          .catch(() => {
            // Local fallback already saved
          });
      }
    },
    [isAuthenticated, isVerifiedMember, records, userId, workspaceId]
  );

  // Automatic Welcome Eligibility Check (respects session cap, completion, dismissal)
  useEffect(() => {
    if (loading || workspaceLoading || !isAuthenticated || !isVerifiedMember) return;
    if (activeTourId || welcomeOpen || helpOpen) return;

    const result = evaluateGuidanceEligibility({
      records,
      entry: {
        guidanceId: GUIDANCE_IDS.welcome,
        guidanceVersion: 1,
        type: 'welcome',
        scope: 'user',
      },
      hasActiveOverlay: Boolean(activeTourId || welcomeOpen || helpOpen),
      autoPromptsShownInSession: sessionPrompts,
      inRelevantContext: location.pathname.startsWith('/app'),
    });

    if (result.eligible) {
      setWelcomeOpen(true);
      setSessionPrompts(incrementSessionPromptCount(userId));
      persistTransition({
        guidanceId: GUIDANCE_IDS.welcome,
        guidanceVersion: 1,
        type: 'welcome',
        scope: 'user',
        status: 'shown',
      });
    }
  }, [
    loading,
    workspaceLoading,
    isAuthenticated,
    isVerifiedMember,
    records,
    activeTourId,
    welcomeOpen,
    helpOpen,
    sessionPrompts,
    location.pathname,
    persistTransition,
  ]);

  const activeTour = activeTourId ? TOUR_DEFINITIONS[activeTourId] ?? null : null;
  const activeStep = activeTour ? activeTour.steps[activeStepIndex] ?? null : null;

  const chapters = useMemo(
    () => (activeTour ? computeChapterRanges(activeTour) : []),
    [activeTour]
  );
  const activeChapterIndex = useMemo(() => {
    if (chapters.length === 0) return -1;
    const found = chapters.findIndex(
      (range) => activeStepIndex >= range.startIndex && activeStepIndex <= range.endIndex
    );
    return found;
  }, [chapters, activeStepIndex]);

  // Resume an unfinished tour from its last checkpoint, unless the guidance
  // record shows the tour was already completed, skipped, or dismissed.
  useEffect(() => {
    if (checkpointRestoredRef.current) return;
    if (loading || workspaceLoading || !isAuthenticated || sessionStatus !== 'authenticated' || !isVerifiedMember) return;
    checkpointRestoredRef.current = true;
    const saved = loadTourCheckpoint(userId);
    if (!saved) return;
    const tour = TOUR_DEFINITIONS[saved.tourId];
    if (!tour || saved.stepIndex >= tour.steps.length) {
      clearTourCheckpoint(userId);
      setCheckpoint(null);
      return;
    }
    const record = records.find((r) => r.guidance_id === tour.guidanceId);
    if (
      record &&
      (record.lifecycle_status === 'completed' ||
        record.lifecycle_status === 'skipped' ||
        record.lifecycle_status === 'dismissed')
    ) {
      clearTourCheckpoint(userId);
      setCheckpoint(null);
      return;
    }
    setActiveTourId(saved.tourId);
    setActiveStepIndex(saved.stepIndex);
    setCheckpoint(saved);
  }, [loading, workspaceLoading, isAuthenticated, isVerifiedMember, sessionStatus, records, userId]);

  const startTour = useCallback(
    (
      tourId: string,
      options?: { isManual?: boolean; startAt?: number; viaUpgrade?: boolean }
    ) => {
      const tour = TOUR_DEFINITIONS[tourId];
      if (!tour) return;
      setWelcomeOpen(false);
      setHelpOpen(false);
      clearTourCheckpoint(userId);
      setCheckpoint(null);
      const startAt = Math.min(
        Math.max(0, options?.startAt ?? 0),
        Math.max(0, tour.steps.length - 1)
      );
      setEnteredViaUpgrade(options?.viaUpgrade === true);
      setActiveTourId(tourId);
      setActiveStepIndex(startAt);
      persistTransition({
        guidanceId: tour.guidanceId,
        guidanceVersion: tour.guidanceVersion,
        type: 'tour',
        scope: tour.scope,
        status: 'shown',
      });
      const firstStep = tour.steps[startAt];
      if (firstStep && location.pathname !== firstStep.route) {
        navigate(firstStep.route);
      }
    },
    [location.pathname, navigate, persistTransition, userId]
  );

  // Tour version upgrade: users who completed an older tour version are
  // auto-offered the newly introduced chapters (starting at the first new
  // step) exactly once per version, without replaying the entire tour.
  useEffect(() => {
    if (versionUpgradeRef.current) return;
    if (loading || workspaceLoading || !isAuthenticated || sessionStatus !== 'authenticated' || !isVerifiedMember) return;
    if (activeTourId || welcomeOpen || helpOpen) return;

    versionUpgradeRef.current = true;
    const tour = TOUR_DEFINITIONS[GUIDANCE_IDS.workspaceTour];
    if (!tour) return;
    const record = records.find((r) => r.guidance_id === tour.guidanceId);
    if (!record || record.lifecycle_status !== 'completed') return;
    const startIndex = computeVersionUpgradeStartIndex(tour, record.guidance_version);
    if (startIndex < 0) return;

    setEnteredViaUpgrade(true);
    startTour(tour.id, { startAt: startIndex, viaUpgrade: true });
  }, [
    loading,
    workspaceLoading,
    isAuthenticated,
    isVerifiedMember,
    sessionStatus,
    records,
    activeTourId,
    welcomeOpen,
    helpOpen,
    startTour,
  ]);

  // Persist the active tour checkpoint on every step change (scoped to this user).
  useEffect(() => {
    if (!activeTour || !activeStep) return;
    setCheckpoint(
      saveTourCheckpoint({ tourId: activeTour.id, stepIndex: activeStepIndex }, userId)
    );
  }, [activeTour, activeStep, activeStepIndex, userId]);

  // Navigate to step's route if needed when tour step changes
  useEffect(() => {
    if (!activeStep) return;
    if (location.pathname !== activeStep.route) {
      navigate(activeStep.route);
    }
  }, [activeStep, location.pathname, navigate]);

  const finishTour = useCallback(
    (navigateTo?: string) => {
      if (!activeTour) return;
      persistTransition({
        guidanceId: activeTour.guidanceId,
        guidanceVersion: activeTour.guidanceVersion,
        type: 'tour',
        scope: activeTour.scope,
        status: 'completed',
      });
      clearTourCheckpoint(userId);
      setCheckpoint(null);
      setActiveTourId(null);
      setActiveStepIndex(0);
      if (navigateTo && location.pathname !== navigateTo) {
        navigate(navigateTo);
      }
    },
    [activeTour, location.pathname, navigate, persistTransition, userId]
  );

  const goToStep = useCallback(
    (stepIndex: number) => {
      if (!activeTour) return;
      const clamped = Math.min(Math.max(0, stepIndex), activeTour.steps.length - 1);
      setActiveStepIndex(clamped);
    },
    [activeTour]
  );

  const goToChapter = useCallback(
    (chapterIndex: number) => {
      if (chapters.length === 0) return;
      const clamped = Math.min(Math.max(0, chapterIndex), chapters.length - 1);
      setActiveStepIndex(chapters[clamped].startIndex);
    },
    [chapters]
  );

  const skipChapter = useCallback(() => {
    if (chapters.length === 0 || !activeTour) return;
    const next = activeChapterIndex + 1;
    if (next >= 0 && next < chapters.length) {
      setActiveStepIndex(chapters[next].startIndex);
      return;
    }
    // Skipping the final chapter lands on the completion summary
    setActiveStepIndex(activeTour.steps.length - 1);
  }, [activeChapterIndex, activeTour, chapters]);

  const nextStep = useCallback(() => {
    if (!activeTour) return;
    if (activeStepIndex + 1 >= activeTour.steps.length) {
      finishTour();
    } else {
      setActiveStepIndex((i) => i + 1);
    }
  }, [activeTour, activeStepIndex, finishTour]);

  const prevStep = useCallback(() => {
    setActiveStepIndex((i) => Math.max(0, i - 1));
  }, []);

  const skipTour = useCallback(() => {
    if (!activeTour) return;
    persistTransition({
      guidanceId: activeTour.guidanceId,
      guidanceVersion: activeTour.guidanceVersion,
      type: 'tour',
      scope: activeTour.scope,
      status: 'skipped',
    });
    clearTourCheckpoint(userId);
    setCheckpoint(null);
    setActiveTourId(null);
    setActiveStepIndex(0);
  }, [activeTour, persistTransition, userId]);

  const closeTour = useCallback(() => {
    if (!activeTour) return;
    persistTransition({
      guidanceId: activeTour.guidanceId,
      guidanceVersion: activeTour.guidanceVersion,
      type: 'tour',
      scope: activeTour.scope,
      status: 'dismissed',
    });
    clearTourCheckpoint(userId);
    setCheckpoint(null);
    setActiveTourId(null);
    setActiveStepIndex(0);
  }, [activeTour, persistTransition, userId]);

  const dismissWelcome = useCallback(
    (startTourAfter = false) => {
      setWelcomeOpen(false);
      persistTransition({
        guidanceId: GUIDANCE_IDS.welcome,
        guidanceVersion: 1,
        type: 'welcome',
        scope: 'user',
        status: startTourAfter ? 'completed' : 'dismissed',
      });
      if (startTourAfter) {
        startTour(GUIDANCE_IDS.workspaceTour, { isManual: true });
      } else {
        const mainTour = TOUR_DEFINITIONS[GUIDANCE_IDS.workspaceTour];
        if (mainTour) {
          persistTransition({
            guidanceId: mainTour.guidanceId,
            guidanceVersion: mainTour.guidanceVersion,
            type: 'tour',
            scope: mainTour.scope,
            status: 'skipped',
          });
        }
      }
    },
    [persistTransition, startTour]
  );

  const dismissChecklist = useCallback(() => {
    persistTransition({
      guidanceId: GUIDANCE_IDS.checklistDismissed,
      guidanceVersion: 1,
      type: 'checklist',
      scope: 'workspace',
      status: 'dismissed',
    });
  }, [persistTransition]);

  const reopenChecklist = useCallback(() => {
    persistTransition({
      guidanceId: GUIDANCE_IDS.checklistDismissed,
      guidanceVersion: 1,
      type: 'checklist',
      scope: 'workspace',
      status: 'not_seen',
    });
    setHelpOpen(false);
  }, [persistTransition]);

  const dismissContextualNote = useCallback(
    (guidanceId: string) => {
      persistTransition({
        guidanceId,
        guidanceVersion: 1,
        type: 'contextual_note',
        scope: 'user',
        status: 'dismissed',
      });
    },
    [persistTransition]
  );

  const toggleAutoTips = useCallback(
    (disabled: boolean) => {
      persistTransition({
        guidanceId: GUIDANCE_IDS.autoTipsDisabled,
        guidanceVersion: 1,
        type: 'contextual_note',
        scope: 'user',
        status: disabled ? 'dismissed' : 'not_seen',
      });
    },
    [persistTransition]
  );

  const recordMilestone = useCallback(
    (guidanceId: string) => {
      const existing = records.find((r) => r.guidance_id === guidanceId);
      if (existing?.lifecycle_status === 'completed') return;
      persistTransition({
        guidanceId,
        guidanceVersion: 1,
        type: 'feature_intro',
        scope: 'workspace',
        status: 'completed',
      });
    },
    [persistTransition, records]
  );

  const resetAllOnboarding = useCallback(async () => {
    setActiveTourId(null);
    setActiveStepIndex(0);
    setWelcomeOpen(false);
    clearTourCheckpoint(userId);
    setCheckpoint(null);
    setRecords([]);
    clearLocalOnboardingRecords(userId, workspaceId);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(`${SESSION_CAP_STORAGE_KEY}.${userId || 'anon'}`);
      } catch {
        // Ignore
      }
    }
    setSessionPrompts(0);
    if (isAuthenticated && isVerifiedMember) {
      await api.resetOnboardingState(workspaceId).catch(() => {});
    }
  }, [isAuthenticated, isVerifiedMember, userId, workspaceId]);

  const getRecord = useCallback(
    (guidanceId: string) => records.find((r) => r.guidance_id === guidanceId),
    [records]
  );

  const checklistDismissed = useMemo(() => {
    const rec = records.find((r) => r.guidance_id === GUIDANCE_IDS.checklistDismissed);
    return rec?.lifecycle_status === 'dismissed' || rec?.lifecycle_status === 'completed';
  }, [records]);

  const autoTipsDisabled = useMemo(() => {
    const rec = records.find((r) => r.guidance_id === GUIDANCE_IDS.autoTipsDisabled);
    return rec?.lifecycle_status === 'dismissed';
  }, [records]);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      records,
      loading,
      welcomeOpen,
      helpOpen,
      activeTour,
      activeStepIndex,
      activeStep,
      chapters,
      activeChapterIndex,
      enteredViaUpgrade,
      checklistDismissed,
      autoTipsDisabled,
      checkpoint,
      setHelpOpen,
      startTour,
      goToStep,
      goToChapter,
      nextStep,
      prevStep,
      skipChapter,
      skipTour,
      closeTour,
      finishTour,
      dismissWelcome,
      dismissChecklist,
      reopenChecklist,
      dismissContextualNote,
      toggleAutoTips,
      recordMilestone,
      resetAllOnboarding,
      getRecord,
    }),
    [
      records,
      loading,
      welcomeOpen,
      helpOpen,
      activeTour,
      activeStepIndex,
      activeStep,
      chapters,
      activeChapterIndex,
      enteredViaUpgrade,
      checklistDismissed,
      autoTipsDisabled,
      checkpoint,
      startTour,
      goToStep,
      goToChapter,
      nextStep,
      prevStep,
      skipChapter,
      skipTour,
      closeTour,
      finishTour,
      dismissWelcome,
      dismissChecklist,
      reopenChecklist,
      dismissContextualNote,
      toggleAutoTips,
      recordMilestone,
      resetAllOnboarding,
      getRecord,
    ]
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
};
