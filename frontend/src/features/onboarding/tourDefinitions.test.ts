import { describe, it, expect } from 'vitest';
import {
  computeChapterRanges,
  computeVersionUpgradeStartIndex,
  GUIDANCE_IDS,
  TOUR_DEFINITIONS,
  type TourDefinition,
} from './tourDefinitions';

const mainTour: TourDefinition = TOUR_DEFINITIONS[GUIDANCE_IDS.workspaceTour];

describe('workspace tour chapter structure', () => {
  it('declares exactly seven ordered chapters', () => {
    expect(mainTour.chapters).toHaveLength(7);
    const titles = mainTour.chapters!.map((c) => c.title);
    expect(titles).toEqual([
      'Welcome to Hopper',
      'Dashboard & Workspace',
      'Repositories & GitHub',
      'Failure Intelligence',
      'Diagnosis & Developer Workflow',
      'Feedback & Support',
      'Personalization & Productivity',
    ]);
  });

  it('assigns every step to a declared chapter with no orphans', () => {
    const chapterIds = new Set(mainTour.chapters!.map((c) => c.id));
    for (const step of mainTour.steps) {
      expect(chapterIds.has(step.chapter), `step ${step.id} references unknown chapter`).toBe(true);
    }
  });

  it('keeps chapters contiguous: each chapter occupies one consecutive block of steps', () => {
    const ranges = computeChapterRanges(mainTour);
    expect(ranges).toHaveLength(7);
    for (let i = 1; i < ranges.length; i += 1) {
      expect(ranges[i].startIndex).toBe(ranges[i - 1].endIndex + 1);
    }
    expect(ranges[0].startIndex).toBe(0);
    expect(ranges[ranges.length - 1].endIndex).toBe(mainTour.steps.length - 1);
  });

  it('targets the completion step last', () => {
    const last = mainTour.steps[mainTour.steps.length - 1];
    expect(last.kind).toBe('completion');
  });

  it('gives every spotlight step a route and target', () => {
    for (const step of mainTour.steps) {
      expect(step.route, step.id).toMatch(/^\/(app|dashboard|admin)/);
      expect(step.target.length, step.id).toBeGreaterThan(0);
      expect(step.body.length, step.id).toBeGreaterThan(40);
    }
  });

  it('flags version-4 steps consistently for upgrade re-entry', () => {
    const flagged = mainTour.steps.filter((s) => s.introducedIn === mainTour.guidanceVersion);
    expect(flagged.length).toBeGreaterThan(5);
    for (const step of mainTour.steps) {
      if (step.introducedIn !== undefined) {
        expect(step.introducedIn).toBeLessThanOrEqual(mainTour.guidanceVersion);
      }
    }
  });
});

describe('computeChapterRanges', () => {
  it('returns [] for tours without chapters', () => {
    expect(computeChapterRanges({ ...mainTour, chapters: undefined })).toEqual([]);
  });

  it('skips chapters without steps instead of throwing', () => {
    const tour: TourDefinition = {
      ...mainTour,
      chapters: [{ id: 'ghost', title: 'Ghost', summary: 'empty' }, ...mainTour.chapters!],
    };
    const ranges = computeChapterRanges(tour);
    expect(ranges.map((r) => r.chapter.id)).not.toContain('ghost');
  });
});

describe('computeVersionUpgradeStartIndex', () => {
  it('returns -1 when the stored version is current', () => {
    expect(computeVersionUpgradeStartIndex(mainTour, 4)).toBe(-1);
    expect(computeVersionUpgradeStartIndex(mainTour, 5)).toBe(-1);
  });

  it('lands on the first step introduced after the completed version', () => {
    const idx = computeVersionUpgradeStartIndex(mainTour, 3);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(mainTour.steps[idx].introducedIn).toBe(4);
    // Everything before it belongs to the older version
    for (let i = 0; i < idx; i += 1) {
      expect(mainTour.steps[i].introducedIn ?? 1).toBeLessThanOrEqual(3);
    }
  });

  it('returns -1 for tours with no flagged new steps', () => {
    const tour: TourDefinition = {
      ...mainTour,
      guidanceId: 'x',
      guidanceVersion: 2,
      steps: [{ id: 'a', chapter: 'c', target: 't', route: '/app/overview', title: 'A', body: 'Body text.' }],
    };
    expect(computeVersionUpgradeStartIndex(tour, 1)).toBe(-1);
  });
});
