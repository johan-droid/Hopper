import { ROUTES } from '../../lib/routes';
import type { GuidanceCatalogEntry } from './lifecycle';

export interface TourStep {
  id: string;
  target: string; // matches [data-tour="<target>"]
  route: string;
  title: string;
  body: string;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'auto';
  /** Optional safe fallback explanation if the target element is not currently mounted */
  missingTargetHint?: string;
}

export interface TourDefinition extends GuidanceCatalogEntry {
  id: string;
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  steps: TourStep[];
}

export const GUIDANCE_IDS = {
  welcome: 'welcome.v1',
  workspaceTour: 'workspace-tour.v1',
  githubSetup: 'github-setup.v1',
  understandFailures: 'understand-failures.v1',
  firstDiagnosis: 'first-diagnosis.v1',
  integrationsSettings: 'integrations-settings.v1',
  checklistDismissed: 'checklist.dismissed.v1',
  autoTipsDisabled: 'tips.auto_disabled.v1',
  visitedRepos: 'milestone.visited-repos.v1',
  openedFailure: 'milestone.opened-failure.v1',
  completedDiagnosis: 'milestone.completed-diagnosis.v1',
  featureHealthDashboard: 'feature.health-dashboard.v1',
} as const;

export const TOUR_DEFINITIONS: Record<string, TourDefinition> = {
  [GUIDANCE_IDS.workspaceTour]: {
    id: GUIDANCE_IDS.workspaceTour,
    guidanceId: GUIDANCE_IDS.workspaceTour,
    guidanceVersion: 1,
    type: 'tour',
    scope: 'workspace',
    title: 'Understanding your workspace',
    subtitle: 'Learn how Hopper organizes repositories, health signals, and failure trends.',
    estimatedMinutes: 2,
    steps: [
      {
        id: 'ws-identity',
        target: 'hopper-logo',
        route: ROUTES.overview,
        title: 'Welcome to Hopper',
        body: 'Hopper is your CI/CD failure diagnosis workspace. Clicking the Hopper logo always brings you back to your workspace overview.',
        placement: 'right',
      },
      {
        id: 'ws-selector',
        target: 'workspace-selector',
        route: ROUTES.overview,
        title: 'Workspace selector',
        body: 'Your workspace organizes the repositories and engineering activity you want to monitor. Select the workspace you want to investigate.',
        placement: 'right',
      },
      {
        id: 'ws-nav',
        target: 'sidebar-nav',
        route: ROUTES.overview,
        title: 'Workspace navigation',
        body: 'Switch between Overview, Repositories, Pipeline Activity, Investigations, Diagnosis History, Reliability Trends, and Management settings.',
        placement: 'right',
      },
      {
        id: 'ws-overview-health',
        target: 'overview-health',
        route: ROUTES.overview,
        title: 'Workspace health indicator',
        body: 'This is your engineering health overview. It summarizes recorded CI failures, recurring signatures, and trends derived from your recorded data and current application logic.',
        placement: 'bottom',
      },
      {
        id: 'ws-overview-trends',
        target: 'overview-trends',
        route: ROUTES.overview,
        title: 'Failure activity & recurring signatures',
        body: 'Inspect failure volume across 7, 14, or 30 days alongside your most frequent normalized error signatures.',
        placement: 'top',
      },
      {
        id: 'ws-user-menu',
        target: 'user-menu',
        route: ROUTES.overview,
        title: 'Account, theme & preferences',
        body: 'Access your GitHub session, theme toggle, Help & onboarding controls, and sign-out from the topbar.',
        placement: 'bottom',
      },
    ],
  },

  [GUIDANCE_IDS.githubSetup]: {
    id: GUIDANCE_IDS.githubSetup,
    guidanceId: GUIDANCE_IDS.githubSetup,
    guidanceVersion: 1,
    type: 'tour',
    scope: 'workspace',
    title: 'Connect GitHub & synchronize repositories',
    subtitle: 'See how Hopper authenticates with minimal OAuth scopes and syncs your repositories.',
    estimatedMinutes: 2,
    steps: [
      {
        id: 'gh-why',
        target: 'repo-sync-button',
        route: ROUTES.repositories,
        title: 'Why Hopper connects to GitHub',
        body: 'Hopper uses minimal identity OAuth scopes (read:user, user:email) to verify your account, and GitHub App webhooks to stream failed workflow logs and post sticky PR diagnoses.',
        placement: 'bottom',
        missingTargetHint: 'Use the Sync with GitHub button on the Repositories page or in your account menu to start synchronization.',
      },
      {
        id: 'gh-sync-action',
        target: 'repo-sync-button',
        route: ROUTES.repositories,
        title: 'Synchronize repositories',
        body: 'Click "Sync with GitHub" whenever you want to refresh your organizations and repositories into the active workspace. Hopper never initiates external auth without your click.',
        placement: 'bottom',
      },
      {
        id: 'gh-repo-list',
        target: 'repository-list',
        route: ROUTES.repositories,
        title: 'Repository listing & workspace association',
        body: 'Repositories visible in your active workspace appear here with their default branch, active state, and workspace linkage. If none appear yet, check Integrations or run a GitHub sync.',
        placement: 'top',
      },
    ],
  },

  [GUIDANCE_IDS.understandFailures]: {
    id: GUIDANCE_IDS.understandFailures,
    guidanceId: GUIDANCE_IDS.understandFailures,
    guidanceVersion: 1,
    type: 'tour',
    scope: 'workspace',
    title: 'Understand recorded failures',
    subtitle: 'Explore workflow failures, normalized signatures, and flakiness indicators.',
    estimatedMinutes: 2,
    steps: [
      {
        id: 'fail-activity-feed',
        target: 'activity-feed',
        route: ROUTES.activity,
        title: 'Pipeline Activity feed',
        body: 'Each row represents a recorded CI workflow failure scoped to a repository. Filter by repository, time range, result, commit SHA, or branch.',
        placement: 'top',
      },
      {
        id: 'fail-filters',
        target: 'activity-filters',
        route: ROUTES.activity,
        title: 'Categories, signatures & flakiness',
        body: 'Hopper normalizes volatile tokens (UUIDs, timestamps, line numbers) into SHA-256 failure signatures so recurring issues group together. Flakiness reflects how often a failure behaves inconsistently across retries and branches.',
        placement: 'bottom',
      },
      {
        id: 'fail-open-investigation',
        target: 'nav-investigations',
        route: ROUTES.activity,
        title: 'Deep-dive investigation',
        body: 'From any recorded failure or signature, open Investigations to inspect cross-run evidence, sanitized logs, and root-cause diagnoses.',
        placement: 'right',
      },
    ],
  },

  [GUIDANCE_IDS.firstDiagnosis]: {
    id: GUIDANCE_IDS.firstDiagnosis,
    guidanceId: GUIDANCE_IDS.firstDiagnosis,
    guidanceVersion: 1,
    type: 'tour',
    scope: 'workspace',
    title: 'Perform your first diagnosis',
    subtitle: 'Paste a CI failure log, understand secret scrubbing, and run a real diagnosis.',
    estimatedMinutes: 2,
    steps: [
      {
        id: 'diag-nav',
        target: 'nav-investigations',
        route: ROUTES.investigations,
        title: 'Investigations workspace',
        body: 'Investigations lets you analyze a stored failure signature or paste a raw CI failure log for immediate root-cause diagnosis.',
        placement: 'right',
      },
      {
        id: 'diag-log-input',
        target: 'diagnose-log',
        route: ROUTES.investigations,
        title: 'Paste or select CI failure logs',
        body: 'Include stack traces, assertion errors, or exit codes (up to 500 KB). Hopper applies secret-scrubbing protections before storage or AI prompting, though you should still avoid pasting raw production credentials.',
        placement: 'top',
      },
      {
        id: 'diag-submit',
        target: 'diagnose-submit',
        route: ROUTES.investigations,
        title: 'Run diagnosis when ready',
        body: 'Click "Run diagnosis" to process the log. Hopper never runs AI inference automatically without your action. Once complete, review the root-cause summary, failure category, confidence estimate, and suggested fix.',
        placement: 'top',
      },
    ],
  },

  [GUIDANCE_IDS.integrationsSettings]: {
    id: GUIDANCE_IDS.integrationsSettings,
    guidanceId: GUIDANCE_IDS.integrationsSettings,
    guidanceVersion: 1,
    type: 'tour',
    scope: 'user',
    title: 'Integrations & workspace governance',
    subtitle: 'Inspect API runtime health, server-side AI providers, billing, members, and security.',
    estimatedMinutes: 2,
    steps: [
      {
        id: 'int-runtime',
        target: 'api-runtime-health',
        route: ROUTES.integrations,
        title: 'API runtime & database health',
        body: 'Live health checks for PostgreSQL, coordination locks, and the durable queue outbox.',
        placement: 'bottom',
      },
      {
        id: 'int-services',
        target: 'connected-services',
        route: ROUTES.integrations,
        title: 'Honest integration states',
        body: 'Hopper distinguishes Verified from this browser, Configured server-side (credentials never reach the browser), and Not configured—never marking an integration active by assumption.',
        placement: 'top',
      },
      {
        id: 'int-settings',
        target: 'settings-tabs',
        route: ROUTES.settingsGeneral,
        title: 'Members, security & billing',
        body: 'Review workspace member roles, active GitHub session security guarantees, and plan usage limits across Settings.',
        placement: 'bottom',
      },
    ],
  },
};

export const CONTEXTUAL_HELP_COPY = {
  workspaceHealth: {
    title: 'Workspace health',
    body: 'An overview of recorded failure activity and diagnosis signals within the selected time window. Derived from recorded data rather than an external benchmark.',
  },
  failureSignature: {
    title: 'Failure signature',
    body: 'A normalized SHA-256 fingerprint used to group recurring failures that share the same underlying error pattern across runs and branches.',
  },
  flakiness: {
    title: 'Flakiness score',
    body: 'An indicator of how often a failure behaves inconsistently across same-SHA retries, cross-PR spread, and category priors.',
  },
  diagnosisConfidence: {
    title: 'Diagnosis confidence',
    body: 'An estimate of how strongly the available log evidence supports the proposed root cause.',
  },
  aiProvider: {
    title: 'AI provider configuration',
    body: 'Server-side inference configuration (Groq, NVIDIA NIM, Anthropic, OpenAI, or deterministic fallback). Provider credentials are never exposed through the browser.',
  },
  secretScrubbing: {
    title: 'Secret scrubbing',
    body: 'Hopper redacts common credential patterns (AWS keys, GitHub tokens, database URIs, private keys) before storage or AI prompting. Still avoid pasting live secrets when unnecessary.',
  },
} as const;
