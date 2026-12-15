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
  /** Optional non-mutating knowledge check; navigation never requires answering it */
  checkpoint?: {
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  };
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
    guidanceVersion: 3,
    type: 'tour',
    scope: 'user',
    title: 'Hopper field tour',
    subtitle: 'Thirteen stages from your first login through repositories, pipelines, failures, AI diagnosis, analytics, integrations, feedback, and settings.',
    estimatedMinutes: 4,
    steps: [
      {
        id: 'stage-0-welcome',
        target: 'overview-health',
        route: ROUTES.overview,
        title: 'Welcome to Hopper',
        body: 'Hopper is your field guide to CI reliability. In thirteen short stages you will learn where failures land, how signatures group them, and how diagnoses are grounded in scrubbed log evidence.',
        placement: 'bottom',
        missingTargetHint: 'Overview is where every workspace visit begins: health verdict, attention items, and failure volume.',
      },
      {
        id: 'stage-1-workspace-nav',
        target: 'workspace-selector',
        route: ROUTES.overview,
        title: 'Workspace & navigation',
        body: 'Switch between personal and team workspaces here; every repository, failure, and diagnosis is scoped to the active workspace. The sidebar groups Workspace pages above Manage pages, and collapses when you need more room.',
        placement: 'right',
        missingTargetHint: 'Use the workspace selector at the top of the sidebar (or inside the mobile navigation drawer).',
      },
      {
        id: 'stage-2-dashboard',
        target: 'overview-health',
        route: ROUTES.overview,
        title: 'Health dashboard',
        body: 'Review the workspace health verdict, recent failure volume, recurring signatures, and attention items. Every number comes from recorded API data—until a repository is connected and failures arrive, cards show honest empty states rather than sample metrics. Switch the time window to compare 7, 14, and 30 days.',
        placement: 'bottom',
        missingTargetHint: 'Overview surfaces your workspace health verdict, recent failures, and trend charts.',
      },
      {
        id: 'stage-3-connect-repo',
        target: 'repo-sync-button',
        route: ROUTES.repositories,
        title: 'Connect repositories',
        body: 'Sync with GitHub pulls the organizations and repositories your GitHub installation can access into the active workspace. Signing in with GitHub only proves your identity; repository access is a separate authorization granted by the GitHub App installation. Hopper never starts GitHub sync or OAuth on its own during this tour—use the clearly labeled button when you are ready.',
        placement: 'bottom',
        missingTargetHint: 'Use Sync with GitHub on the Repositories page or from the account menu.',
        checkpoint: {
          prompt: 'What does the “Sync with GitHub” button do?',
          options: [
            'Automatically grants Hopper write access to all repositories',
            'Imports repositories your GitHub installation can access into the active workspace',
            'Signs you out of your Hopper account',
          ],
          correctIndex: 1,
          explanation: 'Sync only refreshes repositories that the GitHub installation already authorizes; it does not widen permissions.',
        },
      },
      {
        id: 'stage-4-repositories',
        target: 'repository-list',
        route: ROUTES.repositories,
        title: 'Repository index',
        body: 'Inspect connected repositories, default branches, and workspace linkage. Filter the list, open a repository for its recorded failures, or sync again whenever installations change.',
        placement: 'top',
        missingTargetHint: 'The Repositories page lists every repository linked to this workspace.',
      },
      {
        id: 'stage-5-pipelines',
        target: 'activity-feed',
        route: ROUTES.activity,
        title: 'Pipeline activity',
        body: 'Each row is a stored CI workflow outcome for a repository, with branch, commit SHA, duration, exit status, and a failure indicator. Filter by time window, result, commit SHA, or branch, then open a failure to inspect the sliced, secret-scrubbed log window. Queued, running, successful, failed, and cancelled states are only shown when the backend actually reports them.',
        placement: 'top',
      },
      {
        id: 'stage-6-failures',
        target: 'diagnoses-history',
        route: ROUTES.diagnoses,
        title: 'Investigate failures & signatures',
        body: 'Hopper normalizes volatile tokens such as timestamps, memory addresses, and file line numbers into SHA-256 failure signatures, so recurring failures collapse into one investigation trail. Open a stored failure from Pipeline Activity to read its error category, scrubbed log excerpt, related failures, and flakiness score. Diagnoses in this history are real records from this workspace—the tour never inserts sample failures.',
        placement: 'top',
        checkpoint: {
          prompt: 'What is the purpose of a SHA-256 failure signature?',
          options: [
            'It encrypts the CI log before sending it to GitHub',
            'It groups recurring failures that share the same normalized error pattern',
            'It replaces the need to read any log evidence',
          ],
          correctIndex: 1,
          explanation: 'Signatures collapse repeated occurrences across commits, branches, and retries while the raw log evidence stays inspectable.',
        },
      },
      {
        id: 'stage-7-ai-diagnosis',
        target: 'diagnose-log',
        route: ROUTES.investigations,
        title: 'AI diagnosis',
        body: 'Paste a scrubbed log or open a signature to start an investigation. After you press “Run diagnosis”, Hopper shows a root-cause summary, line-grounded evidence, a confidence estimate when supplied, and suggested remediation. AI output can be wrong: treat suggested fixes as proposals to review, never as changes Hopper already applied. Nothing is sent to an AI provider until you explicitly submit, so this tour triggers no paid inference.',
        placement: 'top',
      },
      {
        id: 'stage-8-analytics',
        target: 'trends-overview',
        route: ROUTES.trends,
        title: 'Reliability analytics',
        body: 'Track failure volume over the last 21 days of recorded events, pass rate for sampled runs, error category distribution, and per-repository reliability. Charts use only database-backed buckets; an empty chart means no matching records exist, which is different from a measured zero. Use pipeline activity and diagnosis time-range filters to narrow investigations when data is thin.',
        placement: 'bottom',
        checkpoint: {
          prompt: 'What does an empty reliability chart mean?',
          options: [
            'Hopper is still generating historical data',
            'No matching failures were recorded in the sampled data',
            'The repository has a perfect pass rate of 100%',
          ],
          correctIndex: 1,
          explanation: 'Empty states reflect the absence of recorded events, so Hopper never fabricates a trend or claims a measured zero.',
        },
      },
      {
        id: 'stage-9-integrations',
        target: 'connected-services',
        route: ROUTES.integrations,
        title: 'Integrations & runtime',
        body: 'Verify GitHub authentication, webhook configuration, PostgreSQL storage, queue health, and server-side AI providers. Each integration reports its true state rather than assuming it is active. Signing in to Hopper and authorizing repository access are separate steps: reconnect or reauthorize here if a token’s permissions change, and disconnect an integration without affecting your account session.',
        placement: 'top',
      },
      {
        id: 'stage-10-notifications-feedback',
        target: 'notifications-menu',
        route: ROUTES.overview,
        title: 'Notifications, help & feedback',
        body: 'The bell tracks replies and updates from your feedback reports. Nearby, Help restarts this tour, Send feedback opens a bug report or feature request, and ⌘K jumps to any route or action. Security vulnerabilities belong in the dedicated private security-disclosure channel inside Feedback & Support, never in ordinary public feedback or issue trackers.',
        placement: 'bottom',
        missingTargetHint: 'Use the bell, help button, feedback button, and command palette in the top bar.',
      },
      {
        id: 'stage-11-settings',
        target: 'settings-tabs',
        route: ROUTES.settingsGeneral,
        title: 'Settings & account',
        body: 'General, Members, Security, and Billing live here. Manage your profile, workspace metadata, roles and permissions, session security, plan usage, theme, and tour preferences. Administrative controls appear only for roles the backend actually authorizes—hiding a button in the UI never replaces server-side authorization.',
        placement: 'bottom',
      },
      {
        id: 'stage-12-completion',
        target: 'tour-completion',
        route: ROUTES.overview,
        kind: 'completion',
        title: 'You’re ready to use Hopper!',
        body: 'That completes the field tour. Pick your next step below—Hopper tailors it to what your workspace actually contains.',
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
