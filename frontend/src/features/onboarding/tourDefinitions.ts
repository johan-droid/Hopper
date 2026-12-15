import { ROUTES } from '../../lib/routes';
import type { GuidanceCatalogEntry } from './lifecycle';

export interface TourStep {
  id: string;
  target: string; // matches [data-tour="<target>"]
  route: string;
  title: string;
  body: string;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'auto';
  /** Spotlight step against a live UI element, or final completion summary card */
  kind?: 'spotlight' | 'completion';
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
  guideRepositories: 'note.repositories.v1',
  guideDiagnoses: 'note.diagnoses.v1',
  guideInvestigations: 'note.investigations.v1',
  guideIntegrations: 'note.integrations.v1',
  featureHealthDashboard: 'feature.health-dashboard.v1',
} as const;

export const TOUR_DEFINITIONS: Record<string, TourDefinition> = {
  [GUIDANCE_IDS.workspaceTour]: {
    id: GUIDANCE_IDS.workspaceTour,
    guidanceId: GUIDANCE_IDS.workspaceTour,
    guidanceVersion: 2,
    type: 'tour',
    scope: 'user',
    title: 'Hopper workspace tour',
    subtitle: 'Walk through dashboard health, repositories, pipeline activity, failure investigations, AI diagnosis, trends, integrations, and settings.',
    estimatedMinutes: 3,
    steps: [
      {
        id: 'step-overview',
        target: 'overview-health',
        route: ROUTES.overview,
        title: 'Dashboard overview',
        body: 'Review your overall engineering health score, repository summaries, recent workflow failures, and failure volume trends at a glance.',
        placement: 'bottom',
        missingTargetHint: 'Overview surfaces your workspace health verdict, recent failures, and trend charts.',
      },
      {
        id: 'step-workspace-nav',
        target: 'workspace-selector',
        route: ROUTES.overview,
        title: 'Workspace navigation',
        body: 'Switch between personal and team workspaces, keep data scoped per tenant, and jump to Repositories, Activity, Investigations, Reliability, or Settings from the sidebar.',
        placement: 'right',
        missingTargetHint: 'Use the workspace selector in the top-left sidebar (or menu drawer on mobile) to switch workspaces and navigate sections.',
      },
      {
        id: 'step-repositories',
        target: 'repository-list',
        route: ROUTES.repositories,
        title: 'Repository management',
        body: 'Connect GitHub, synchronize repositories on demand, inspect default branches, and link repositories to your active workspace.',
        placement: 'top',
        missingTargetHint: 'Use Sync with GitHub on Repositories to refresh accessible organizations and inspect each repository’s branch and activity.',
      },
      {
        id: 'step-activity',
        target: 'activity-feed',
        route: ROUTES.activity,
        title: 'Pipeline activity',
        body: 'Inspect stored CI workflow executions per repository, filter by time window, status, commit SHA, or branch, and spot recurring build or test failures.',
        placement: 'top',
      },
      {
        id: 'step-investigation',
        target: 'diagnoses-history',
        route: ROUTES.diagnoses,
        title: 'Failure investigation',
        body: 'Hopper normalizes volatile tokens into SHA-256 failure signatures, categorizes errors, tracks recurring occurrences, and stores root-cause analyses.',
        placement: 'top',
      },
      {
        id: 'step-ai-diagnosis',
        target: 'diagnose-log',
        route: ROUTES.investigations,
        title: 'AI diagnosis',
        body: 'Paste scrubbed CI logs to start an ad-hoc investigation on demand, inspect line-grounded log evidence separately from AI hypotheses, and verify suggested checks.',
        placement: 'top',
      },
      {
        id: 'step-trends',
        target: 'trends-overview',
        route: ROUTES.trends,
        title: 'Trends & flakiness',
        body: 'Track historical failure counts, pass rates, error category distribution, and flakiness scoring to pinpoint unstable tests and chronic engineering bottlenecks.',
        placement: 'bottom',
      },
      {
        id: 'step-integrations',
        target: 'connected-services',
        route: ROUTES.integrations,
        title: 'Integrations',
        body: 'Inspect GitHub authentication, GitHub App webhooks, PostgreSQL storage, queue health, and server-side AI providers with verified connection status.',
        placement: 'top',
      },
      {
        id: 'step-settings',
        target: 'settings-tabs',
        route: ROUTES.settingsGeneral,
        title: 'Settings & account',
        body: 'Review account details, workspace membership roles, session security guarantees, and billing limits across Settings.',
        placement: 'bottom',
      },
      {
        id: 'step-completion',
        target: 'tour-completion',
        route: ROUTES.overview,
        kind: 'completion',
        title: 'You’re ready to use Hopper!',
        body: 'Your workspace is ready. Start by connecting your repositories and exploring your engineering health.',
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
