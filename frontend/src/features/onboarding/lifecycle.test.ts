import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildTransitionRecord,
  clearLocalOnboardingRecords,
  clearTourCheckpoint,
  evaluateGuidanceEligibility,
  loadLocalOnboardingRecords,
  loadTourCheckpoint,
  saveTourCheckpoint,
  ONBOARDING_EXPIRY_DEFAULTS,
  saveLocalOnboardingRecord,
  type GuidanceCatalogEntry,
} from './lifecycle';
import { computePopoverPosition } from './TourSpotlightOverlay';
import { GUIDANCE_IDS, TOUR_DEFINITIONS } from './tourDefinitions';

const welcomeEntry: GuidanceCatalogEntry = {
  guidanceId: 'welcome.v1',
  guidanceVersion: 1,
  type: 'welcome',
  scope: 'user',
};

const tourEntry: GuidanceCatalogEntry = {
  guidanceId: 'workspace-tour.v1',
  guidanceVersion: 1,
  type: 'tour',
  scope: 'workspace',
};

const noteEntry: GuidanceCatalogEntry = {
  guidanceId: 'failure-signature-help.v1',
  guidanceVersion: 1,
  type: 'contextual_note',
  scope: 'user',
};

const featureV1: GuidanceCatalogEntry = {
  guidanceId: 'feature.health-dashboard.v1',
  guidanceVersion: 1,
  type: 'feature_intro',
  scope: 'user',
};

const featureV2: GuidanceCatalogEntry = {
  guidanceId: 'feature.health-dashboard.v1',
  guidanceVersion: 2,
  type: 'feature_intro',
  scope: 'user',
};

describe('Adaptive Onboarding Lifecycle Engine', () => {
  const baseTime = new Date('2026-12-01T00:00:00.000Z');

  beforeEach(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.clear();
    }
  });

  it('completed tour does not appear automatically again', () => {
    const completed = buildTransitionRecord({
      guidanceId: tourEntry.guidanceId,
      guidanceVersion: 1,
      type: 'tour',
      status: 'completed',
      now: baseTime,
    });
    const res = evaluateGuidanceEligibility({
      records: [completed],
      entry: tourEntry,
      now: new Date(baseTime.getTime() + 365 * 86_400_000),
    });
    expect(res.eligible).toBe(false);
    expect(res.reason).toBe('already_completed');
  });

  it('dismissed note remains suppressed before expiration and becomes eligible after expiration', () => {
    const dismissed = buildTransitionRecord({
      guidanceId: noteEntry.guidanceId,
      guidanceVersion: 1,
      type: 'contextual_note',
      status: 'dismissed',
      now: baseTime,
    });

    const beforeExpiry = evaluateGuidanceEligibility({
      records: [dismissed],
      entry: noteEntry,
      now: new Date(baseTime.getTime() + ONBOARDING_EXPIRY_DEFAULTS.dismissedNoteSuppressionMs - 1000),
    });
    expect(beforeExpiry.eligible).toBe(false);
    expect(beforeExpiry.reason).toBe('suppressed');

    const afterExpiry = evaluateGuidanceEligibility({
      records: [dismissed],
      entry: noteEntry,
      now: new Date(baseTime.getTime() + ONBOARDING_EXPIRY_DEFAULTS.dismissedNoteSuppressionMs + 1000),
    });
    expect(afterExpiry.eligible).toBe(true);
    expect(afterExpiry.reason).toBe('eligible');
  });

  it('skipped tour respects its 14-day suppression period', () => {
    const skipped = buildTransitionRecord({
      guidanceId: tourEntry.guidanceId,
      guidanceVersion: 1,
      type: 'tour',
      status: 'skipped',
      now: baseTime,
    });

    const day7 = evaluateGuidanceEligibility({
      records: [skipped],
      entry: tourEntry,
      now: new Date(baseTime.getTime() + 7 * 86_400_000),
    });
    expect(day7.eligible).toBe(false);

    const day15 = evaluateGuidanceEligibility({
      records: [skipped],
      entry: tourEntry,
      now: new Date(baseTime.getTime() + 15 * 86_400_000),
    });
    expect(day15.eligible).toBe(true);
  });

  it('new feature version introduces only the relevant guidance while completed unrelated guidance stays completed', () => {
    const completedTour = buildTransitionRecord({
      guidanceId: tourEntry.guidanceId,
      guidanceVersion: 1,
      type: 'tour',
      status: 'completed',
      now: baseTime,
    });
    const completedFeatureV1 = buildTransitionRecord({
      guidanceId: featureV1.guidanceId,
      guidanceVersion: 1,
      type: 'feature_intro',
      status: 'completed',
      now: baseTime,
    });

    const tourCheck = evaluateGuidanceEligibility({
      records: [completedTour, completedFeatureV1],
      entry: tourEntry,
      now: baseTime,
    });
    expect(tourCheck.eligible).toBe(false);

    const featureV2Check = evaluateGuidanceEligibility({
      records: [completedTour, completedFeatureV1],
      entry: featureV2,
      now: baseTime,
    });
    expect(featureV2Check.eligible).toBe(true);
  });

  it('manual restart works despite suppression, overlay lock, or auto-tips disabled', () => {
    const skipped = buildTransitionRecord({
      guidanceId: tourEntry.guidanceId,
      guidanceVersion: 1,
      type: 'tour',
      status: 'skipped',
      now: baseTime,
    });
    const res = evaluateGuidanceEligibility({
      records: [skipped],
      entry: tourEntry,
      now: baseTime,
      isManual: true,
      autoTipsDisabled: true,
      autoPromptsShownInSession: 5,
    });
    expect(res.eligible).toBe(true);
    expect(res.reason).toBe('manual_override');
  });

  it('enforces session frequency caps and prevents simultaneous overlays', () => {
    const capRes = evaluateGuidanceEligibility({
      records: [],
      entry: welcomeEntry,
      autoPromptsShownInSession: 1,
    });
    expect(capRes.eligible).toBe(false);
    expect(capRes.reason).toBe('session_cap_reached');

    const overlayRes = evaluateGuidanceEligibility({
      records: [],
      entry: welcomeEntry,
      hasActiveOverlay: true,
    });
    expect(overlayRes.eligible).toBe(false);
    expect(overlayRes.reason).toBe('overlay_active');
  });

  it('invalid or missing timestamps fail safely without throwing', () => {
    const invalidRecord = {
      guidance_id: noteEntry.guidanceId,
      guidance_version: 1,
      lifecycle_status: 'dismissed' as const,
      expires_at: 'not-a-valid-date',
    };
    const res = evaluateGuidanceEligibility({
      records: [invalidRecord],
      entry: noteEntry,
      now: baseTime,
    });
    expect(res.eligible).toBe(false);
  });

  it('persists and isolates workspace-scoped onboarding records in versioned localStorage fallback', () => {
    if (typeof window === 'undefined') return;
    const recA = buildTransitionRecord({
      guidanceId: tourEntry.guidanceId,
      guidanceVersion: 1,
      type: 'tour',
      workspaceId: 'ws-a',
      status: 'completed',
      now: baseTime,
    });
    saveLocalOnboardingRecord('user-1', recA);

    expect(loadLocalOnboardingRecords('user-1', 'ws-a').length).toBe(1);
    expect(loadLocalOnboardingRecords('user-1', 'ws-b').length).toBe(0);

    clearLocalOnboardingRecords('user-1', 'ws-a');
    expect(loadLocalOnboardingRecords('user-1', 'ws-a').length).toBe(0);
  });

  it('positions spotlight popovers within viewport bounds across desktop and mobile', () => {
    const desktop = computePopoverPosition(
      { top: 750, left: 1300, width: 120, height: 40 },
      { width: 1440, height: 900 },
      220,
      'bottom'
    );
    expect(desktop.isMobile).toBe(false);
    expect(desktop.left).toBeLessThanOrEqual(1440 - 340 - 16);
    expect(desktop.top).toBeLessThanOrEqual(900 - 220 - 16);

    const mobile = computePopoverPosition(
      { top: 100, left: 20, width: 200, height: 40 },
      { width: 390, height: 844 },
      220,
      'bottom'
    );
    expect(mobile.isMobile).toBe(true);

    const missingTarget = computePopoverPosition(null, { width: 1280, height: 800 }, 220, 'bottom');
    expect(missingTarget.top).toBeGreaterThanOrEqual(16);
    expect(missingTarget.left).toBeGreaterThanOrEqual(16);
  });

  it('isolates local fallback records between distinct users', () => {
    if (typeof window === 'undefined') return;
    const completedForUser1 = buildTransitionRecord({
      guidanceId: tourEntry.guidanceId,
      guidanceVersion: 2,
      type: 'tour',
      workspaceId: null,
      status: 'completed',
      now: baseTime,
    });
    saveLocalOnboardingRecord('user-1', completedForUser1);

    expect(loadLocalOnboardingRecords('user-1', null).length).toBe(1);
    expect(loadLocalOnboardingRecords('user-2', null).length).toBe(0);
  });

  it('defines all chapters and steps for the main Hopper product tour ending in completion', () => {
    const mainTour = TOUR_DEFINITIONS[GUIDANCE_IDS.workspaceTour];
    expect(mainTour).toBeDefined();
    expect(mainTour.steps.length).toBe(26);
    expect(mainTour.chapters?.length).toBe(7);
    expect(mainTour.steps[0].route).toBe('/app/overview');
    expect(mainTour.steps[25].kind).toBe('completion');
    expect(mainTour.steps[25].title).toContain('ready to use Hopper');
  });

  it('persists and clears an in-progress tour checkpoint scoped to one user', () => {
    if (typeof window === 'undefined') return;
    expect(loadTourCheckpoint('user-1')).toBeNull();
    saveTourCheckpoint({ tourId: GUIDANCE_IDS.workspaceTour, stepIndex: 4 }, 'user-1');
    const loaded = loadTourCheckpoint('user-1');
    expect(loaded?.tourId).toBe(GUIDANCE_IDS.workspaceTour);
    expect(loaded?.stepIndex).toBe(4);
    // A different signed-in user must never see the first user's checkpoint.
    expect(loadTourCheckpoint('user-2')).toBeNull();
    clearTourCheckpoint('user-1');
    expect(loadTourCheckpoint('user-1')).toBeNull();
  });

  it('defines valid optional interactive checkpoints on the main tour', () => {
    const mainTour = TOUR_DEFINITIONS[GUIDANCE_IDS.workspaceTour];
    const withCheckpoints = mainTour.steps.filter((step) => step.checkpoint);
    expect(withCheckpoints.length).toBeGreaterThanOrEqual(3);
    for (const step of withCheckpoints) {
      const checkpoint = step.checkpoint!;
      expect(checkpoint.prompt.trim().length).toBeGreaterThan(0);
      expect(checkpoint.options.length).toBeGreaterThanOrEqual(2);
      expect(checkpoint.correctIndex).toBeGreaterThanOrEqual(0);
      expect(checkpoint.correctIndex).toBeLessThan(checkpoint.options.length);
      expect(checkpoint.explanation.trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps unique stage IDs and valid 320px mobile popover coordinates', () => {
    const mainTour = TOUR_DEFINITIONS[GUIDANCE_IDS.workspaceTour];
    const ids = new Set(mainTour.steps.map((s) => s.id));
    expect(ids.size).toBe(mainTour.steps.length);
    expect(ids.size).toBe(26);
    for (const step of mainTour.steps) {
      expect(step.title.trim().length).toBeGreaterThan(0);
      expect(step.body.trim().length).toBeGreaterThan(0);
      expect(step.route.startsWith('/app/')).toBe(true);
    }

    const tinyMobile = computePopoverPosition(
      { top: 120, left: 10, width: 280, height: 60 },
      { width: 320, height: 568 },
      240,
      'bottom'
    );
    expect(tinyMobile.isMobile).toBe(true);
    expect(tinyMobile.left).toBeGreaterThanOrEqual(16);
    expect(tinyMobile.top).toBeGreaterThanOrEqual(16);
  });
});
