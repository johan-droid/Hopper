import { ROUTES } from '../../lib/routes';
import type { GuidanceCatalogEntry } from './lifecycle';

export interface TourStep {
  id: string;
  target: string; // matches [data-tour="<target>"]
  route: string;
  title: string;
  body: string;
  /** Chapter this step belongs to; must match an entry of the tour's `chapters` array */
  chapter: string;
  /** Tour version in which this step was introduced; version upgrades resume at the first step newer than the stored completed version */
  introducedIn?: number;
  /** Short practical example: when would a developer actually use this */
  example?: string;
  /** Concrete "try this" nudge the user can act on during or after the step */
  action?: string;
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

export interface TourChapter {
  id: string;
  title: string;
  /** One-line summary shown in the chapter overview navigator */
  summary: string;
}

export interface TourDefinition extends GuidanceCatalogEntry {
  id: string;
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  /** Ordered chapters; every step must belong to exactly one chapter and chapters must be contiguous */
  chapters?: TourChapter[];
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

/**
 * Chapter plan for the main system tour. Chapters are ordered and contiguous:
 * chapter[i]'s steps all appear before chapter[i+1]'s steps in `steps`.
 */
const WORKSPACE_TOUR_CHAPTERS: TourChapter[] = [
  {
    id: 'welcome',
    title: 'Welcome to Hopper',
    summary: 'What Hopper is, what it deliberately does not do, and the path from CI failure to fix.',
  },
  {
    id: 'dashboard',
    title: 'Dashboard & Workspace',
    summary: 'Workspace context, navigation, health indicators, and honest empty states.',
  },
  {
    id: 'github',
    title: 'Repositories & GitHub',
    summary: 'Connecting repositories, authorization boundaries, and sync reliability.',
  },
  {
    id: 'intelligence',
    title: 'Failure Intelligence',
    summary: 'How CI events become fingerprints, flakiness scores, and trustworthy analytics.',
  },
  {
    id: 'workflow',
    title: 'Diagnosis & Developer Workflow',
    summary: 'Running an investigation, reading evidence and confidence, and acting on it.',
  },
  {
    id: 'feedback',
    title: 'Feedback & Support',
    summary: 'Reporting bugs and ideas, private security disclosure, and tracking responses.',
  },
  {
    id: 'productivity',
    title: 'Personalization & Productivity',
    summary: 'Themes, command palette, preferences, and controlling the tour itself.',
  },
];

export const TOUR_DEFINITIONS: Record<string, TourDefinition> = {
  [GUIDANCE_IDS.workspaceTour]: {
    id: GUIDANCE_IDS.workspaceTour,
    guidanceId: GUIDANCE_IDS.workspaceTour,
    guidanceVersion: 4,
    type: 'tour',
    scope: 'user',
    title: 'Hopper field tour',
    subtitle:
      'Seven chapters from first login to daily practice: workspace, repositories, failure intelligence, diagnosis, feedback, and personalization.',
    estimatedMinutes: 6,
    chapters: WORKSPACE_TOUR_CHAPTERS,
    steps: [
      // ── Chapter 1 · Welcome to Hopper ────────────────────────────────────
      {
        id: 'stage-0-welcome',
        chapter: 'welcome',
        target: 'overview-health',
        route: ROUTES.overview,
        title: 'Welcome to Hopper',
        body: 'Hopper is a CI/CD failure diagnosis engine. When automated tests or workflow jobs fail in GitHub Actions, Hopper ingests the event, slices and sanitizes the raw log, fingerprints the failure, and produces an evidence-grounded root-cause diagnosis — so developers spend minutes, not hours, scrolling through megabytes of terminal output.',
        example: 'A pull request’s CI job fails at 2am. By the time the developer opens the PR in the morning, Hopper has already grouped the failure, scored its flakiness, and posted a diagnosis comment.',
        action: 'Click Next to see exactly where Hopper helps — and where it deliberately stays out of the way.',
        placement: 'bottom',
        introducedIn: 4,
        missingTargetHint: 'Overview is where every workspace visit begins: health verdict, attention items, and failure volume.',
      },
      {
        id: 'stage-0b-boundaries',
        chapter: 'welcome',
        target: 'overview-health',
        route: ROUTES.overview,
        title: 'What Hopper does — and does not do',
        body: 'Hopper verifies GitHub webhooks, persists events to a durable outbox, scrubs secrets from logs, collapses repeated failures into signatures, detects flaky tests, and drafts diagnoses you review. It does not run your CI, block merges, edit code, or ever send a log to an AI provider until you explicitly ask for a diagnosis. Every automated action stops at analysis; changes to your repository always stay in your hands.',
        example: 'Hopper will tell you “the JWT verifier expects an active token but the fixture is expired” — it will not open a PR that fixes the fixture for you.',
        action: 'Skim the health card below while you read — you will learn what it measures in Chapter 2.',
        placement: 'bottom',
        introducedIn: 4,
        missingTargetHint: 'Overview is where every workspace visit begins: health verdict, attention items, and failure volume.',
      },
      {
        id: 'stage-0c-pipeline',
        chapter: 'welcome',
        target: 'overview-trends',
        route: ROUTES.overview,
        title: 'The path from failure to fix',
        body: 'One pipeline, six hops: a failed GitHub Actions run fires a verified webhook → the event is stored durably (at-least-once, replay-safe) → the log is sliced to its most relevant tail and stripped of secrets → the failure is fingerprinted by normalizing volatile tokens → AI reasoning drafts a root cause with cited evidence → the result lands in your workspace and as a sticky pull-request comment. The next five chapters walk this pipeline in order.',
        example: 'The same test failing on three commits becomes one fingerprint with three recorded occurrences — one investigation instead of three.',
        placement: 'bottom',
        introducedIn: 4,
        missingTargetHint: 'Trend cards on the Overview summarize recorded failure activity over recent windows.',
      },

      // ── Chapter 2 · Dashboard & Workspace ────────────────────────────────
      {
        id: 'stage-1-workspace-nav',
        chapter: 'dashboard',
        target: 'workspace-selector',
        route: ROUTES.overview,
        title: 'Your workspace is the boundary',
        body: 'Everything in Hopper — repositories, failures, diagnoses, feedback — is scoped to the active workspace shown here. Switch between your personal workspace and team workspaces, and every page below instantly re-scopes: an engineer in Team A never sees Team B’s failures. This is how tenant isolation works in practice, not just in the database.',
        example: 'Consulting on two client repos? Keep them in separate workspaces so diagnoses and feedback never mix.',
        action: 'Open the selector to see your available workspaces — switching is safe and instant.',
        placement: 'right',
        missingTargetHint: 'Use the workspace selector at the top of the sidebar (or inside the mobile navigation drawer).',
      },
      {
        id: 'stage-1b-navigation',
        chapter: 'dashboard',
        target: 'sidebar-nav',
        route: ROUTES.overview,
        title: 'Getting around',
        body: 'The sidebar groups day-to-day pages (Overview, Pipeline Activity, Diagnoses, Investigations, Trends) above Manage pages (Repositories, Integrations, Settings). It collapses when you need room, and on small screens it lives in a slide-out drawer. Any page is also one ⌘K away — the command palette gets its own step in Chapter 7.',
        example: 'After a failure alert, the fastest route is usually Palette → “Pipeline Activity” → filter to the failing branch.',
        placement: 'right',
        introducedIn: 4,
        missingTargetHint: 'The primary navigation runs down the left side on desktop, or inside the mobile drawer.',
      },
      {
        id: 'stage-2-dashboard',
        chapter: 'dashboard',
        target: 'overview-health',
        route: ROUTES.overview,
        title: 'Reading the health dashboard',
        body: 'This card answers “how healthy is this workspace right now”: the overall verdict, recent failure volume, recurring signatures, and items worth attention, over a switchable 7/14/30-day window. Numbers come only from recorded API data. Until a repository is connected and failures arrive, cards show honest empty states rather than sample metrics — an empty chart means “no recorded events”, never a fabricated zero.',
        example: 'A verdict of “attention” with a rising failure count after a dependency upgrade tells you to open Pipeline Activity before merging the next PR.',
        action: 'Try switching the time window — the cards recalculate from recorded events only.',
        placement: 'bottom',
        missingTargetHint: 'Overview surfaces your workspace health verdict, recent failures, and trend charts.',
      },

      // ── Chapter 3 · Repositories & GitHub ────────────────────────────────
      {
        id: 'stage-3-connect-repo',
        chapter: 'github',
        target: 'repo-sync-button',
        route: ROUTES.repositories,
        title: 'Connecting repositories',
        body: '“Sync with GitHub” imports the organizations and repositories your GitHub App installation can access into the active workspace. Signing in with GitHub only proves your identity; repository access is a separate authorization granted by the app installation, and sync never widens it. Hopper never starts OAuth or sync on its own — the button is the only trigger, so nothing external happens unless you click.',
        example: 'Your org installs the Hopper GitHub App on two repos; after sync, exactly those two appear here and nowhere else.',
        action: 'You can press the button for real — sync only reads what the installation already authorizes.',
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
        chapter: 'github',
        target: 'repository-list',
        route: ROUTES.repositories,
        title: 'The repository index & sync reliability',
        body: 'Every connected repository appears here with its default branch, active state, and workspace linkage. Syncs run as durable background jobs: if a sync is interrupted or fails, the staged credentials are retained safely and the job retries — a transient network blip does not force you to reconnect GitHub. When installations change, sync again; repositories you remove from the installation stop receiving webhooks and fade out of new activity.',
        example: 'Wi-Fi drops mid-sync? The job retries with its stored credentials; you only re-authorize if GitHub itself revoked them.',
        action: 'Filter or search the list, and open a repository to see its recorded failures.',
        placement: 'top',
        missingTargetHint: 'The Repositories page lists every repository linked to this workspace.',
      },
      {
        id: 'stage-4b-integrations',
        chapter: 'github',
        target: 'connected-services',
        route: ROUTES.integrations,
        title: 'Authorization boundaries & honest status',
        body: 'This page reports what is actually true: each integration is Verified in this browser, Configured server-side (credentials never reach the browser), or Not configured — never “active by assumption”. GitHub authorization and your Hopper session are independent: reconnect here if a token’s permissions change, or disconnect an integration without being signed out. AI provider keys live only on the server.',
        example: 'If webhook delivery broke after a GitHub App reinstall, this page shows it before your team wonders why failures stopped arriving.',
        placement: 'top',
        missingTargetHint: 'The Integrations page lists GitHub, database, queue, and AI provider status.',
      },

      // ── Chapter 4 · CI/CD Failure Intelligence ───────────────────────────
      {
        id: 'stage-5-pipelines',
        chapter: 'intelligence',
        target: 'activity-feed',
        route: ROUTES.activity,
        title: 'How CI events enter Hopper',
        body: 'Each row is a stored CI workflow outcome for a repository: branch, commit SHA, duration, exit status, and a failure indicator. Events arrive through cryptographically verified GitHub webhooks and are persisted to a durable PostgreSQL outbox with at-least-once delivery — a missed delivery is replayed, never lost, and duplicates are deduplicated. Queued, running, successful, failed, and cancelled states are shown only when the backend actually reports them.',
        example: 'A flaky job that failed on retry appears as two rows for the same SHA — exactly the evidence the flakiness scorer needs.',
        action: 'Filter by result, commit, or branch to find a specific run.',
        placement: 'top',
      },
      {
        id: 'stage-5b-scrubbing',
        chapter: 'intelligence',
        target: 'activity-filters',
        route: ROUTES.activity,
        title: 'Bounded logs, scrubbed secrets',
        body: 'Raw CI logs can exceed 50MB. Hopper caps extraction at the most relevant tail of the log (up to 300 KB), strips ANSI escape codes, and passes everything through the secret scrubber before storage — AWS keys, GitHub tokens, database URIs, and private-key blocks are redacted before anything reaches the database or an AI provider. The same scrubbing applies to logs you paste manually, though you should still avoid pasting live production credentials.',
        example: 'A test that prints its environment — including an AWS_ACCESS_KEY_ID — gets that value masked to *** before Hopper ever stores it.',
        placement: 'bottom',
        introducedIn: 4,
      },
      {
        id: 'stage-6-failures',
        chapter: 'intelligence',
        target: 'diagnoses-history',
        route: ROUTES.diagnoses,
        title: 'Fingerprints collapse noise',
        body: 'Hopper normalizes volatile tokens — UUIDs, memory addresses, timestamps, file line numbers — into canonical SHA-256 failure signatures. Recurring failures across commits, branches, and retries collapse into one investigation trail instead of dozens of near-identical tickets. Each signature keeps its occurrence count, affected runs, and the scrubbed log excerpt, so the raw evidence stays inspectable.',
        example: '“Test timeouts” firing on 14 runs this week becomes one signature with 14 occurrences — and one place to read why.',
        action: 'Open a stored diagnosis to see its signature, category, and related failures.',
        placement: 'top',
        missingTargetHint: 'Diagnoses in this history are real records from this workspace — the tour never inserts sample failures.',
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
        id: 'stage-6b-flakiness',
        chapter: 'intelligence',
        target: 'diagnoses-history',
        route: ROUTES.diagnoses,
        title: 'Flaky-test detection — and its limits',
        body: 'For each signature Hopper computes a flakiness score using Bayesian heuristics over same-SHA retries, spread across pull requests and branches, and error-category priors. A high score means “this failure behaves inconsistently across identical inputs” — a strong hint, not a verdict. The scorer can be wrong in both directions: read the underlying runs before you delete or quarantine a test based on the score alone.',
        example: 'A test that fails only when three PRs run in parallel scores high on cross-PR spread — the signature view shows those runs side by side.',
        placement: 'top',
        introducedIn: 4,
        checkpoint: {
          prompt: 'A failure has a high flakiness score. What should you do?',
          options: [
            'Delete the test immediately — the score is proof it is flaky',
            'Treat it as a signal and inspect the underlying runs before deciding',
            'Re-run the score until it drops below the threshold',
          ],
          correctIndex: 1,
          explanation: 'The score is a probabilistic indicator over recorded retries and branches; the recorded runs are the evidence.',
        },
      },
      {
        id: 'stage-8-analytics',
        chapter: 'intelligence',
        target: 'trends-overview',
        route: ROUTES.trends,
        title: 'Reliability analytics you can trust',
        body: 'Trends chart failure volume over recorded events, pass rate for sampled runs, error-category distribution, and per-repository reliability. Every bucket is database-backed: an empty chart means no matching records exist in the sampled window — different from a measured zero, and Hopper will not pretend otherwise. Use the diagnosis and activity time-range filters to narrow investigations when data is thin.',
        example: 'Before a release freeze, check the 30-day category distribution: a growing “infrastructure timeout” band points at runners, not code.',
        placement: 'bottom',
        missingTargetHint: 'Trends summarizes recorded failure activity; empty charts mean no recorded events in the window.',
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

      // ── Chapter 5 · Diagnosis & Developer Workflow ───────────────────────
      {
        id: 'stage-7a-open',
        chapter: 'workflow',
        target: 'diagnose-log',
        route: ROUTES.investigations,
        title: 'Starting an investigation',
        body: 'Two ways in: paste a CI failure log directly (stack traces, assertion errors, exit codes — up to 500 KB, scrubbed on the way through), or open an existing signature from Diagnoses to investigate the grouped failure with all of its recorded occurrences. Signature-based investigations start from real, already-scrubbed evidence; ad-hoc pastes are best for failures that have not reached Hopper via webhook yet.',
        example: 'A teammate reports “tests failing locally too” — paste their output here and get the same structured analysis the pipeline would produce.',
        placement: 'top',
      },
      {
        id: 'stage-7b-run',
        chapter: 'workflow',
        target: 'diagnose-submit',
        route: ROUTES.investigations,
        title: 'Running a diagnosis — only when you say so',
        body: 'Nothing is sent to any AI provider until you press “Run diagnosis”, so browsing never triggers paid inference. The request routes through Hopper’s multi-provider gateway (Groq, NVIDIA NIM, Anthropic, or OpenAI); if no provider answers, a deterministic rule engine produces a structural reading of the log and the result is clearly labeled as fallback. You always know which path produced your answer.',
        example: 'During a demo you can explore the whole Investigations page safely — no API cost until you deliberately run one.',
        action: 'Ready when you are: press “Run diagnosis” on a real failure to see the next step live.',
        placement: 'top',
        introducedIn: 4,
      },
      {
        id: 'stage-7c-read',
        chapter: 'workflow',
        target: 'diagnose-result',
        route: ROUTES.investigations,
        title: 'Reading a diagnosis honestly',
        body: 'A result gives you a root-cause summary, the exact log lines that support it, a failure category, a flakiness estimate, recommended next checks, and often a local reproduction command. The cited log lines are verified record; the root cause is an inference. When evidence is thin, Hopper says so rather than inventing a conclusion — and confidence is an estimate of support, not a guarantee. Treat every suggested fix as a proposal to review.',
        example: '“AssertionError: expected 200 to equal 500” with two cited lines beats a paragraph of plausible-sounding guesswork — you can verify the claim in seconds.',
        action: 'Run a diagnosis and practice separating cited evidence from inferred cause.',
        placement: 'top',
        introducedIn: 4,
        missingTargetHint: 'The diagnosis result appears on this page after you run one — the tour never fabricates a sample result.',
      },
      {
        id: 'stage-7d-pr',
        chapter: 'workflow',
        target: 'diagnoses-history',
        route: ROUTES.diagnoses,
        title: 'Into the pull request',
        body: 'Diagnoses do not stay trapped in Hopper. For failures attached to a pull request, Hopper posts a single sticky PR comment and continuously updates it — no comment spam across re-runs — with gated teasers on higher tiers. Every diagnosis keeps its links: the failure points back to its workflow run, commit, and branch; the signature links all related occurrences; the diagnosis links the fingerprint behind them. Follow any link to move between code, run, and analysis.',
        example: 'Reviewers open the PR, read the sticky comment’s root cause and evidence, and approve or request changes without leaving GitHub.',
        placement: 'top',
        introducedIn: 4,
      },

      // ── Chapter 6 · Feedback & Support ───────────────────────────────────
      {
        id: 'stage-10a-feedback',
        chapter: 'feedback',
        target: 'feedback-button',
        route: ROUTES.overview,
        title: 'Tell Hopper what broke',
        body: 'The feedback button opens one form with five categories: Bug Report for broken workflows or UI, Feature Request for capability ideas, General for anything else, Improvement for UX or speed, and Performance for slow pages. Pick the closest match — it routes your report to the right review lane. Attach a screenshot for context; submissions get a reference ID immediately.',
        example: 'A trend chart renders but never loads data? Bug Report + screenshot beats a vague “charts are broken”.',
        action: 'Open the form and look at the categories — submitting is optional.',
        placement: 'bottom',
        introducedIn: 4,
        missingTargetHint: 'Use the speech-bubble button in the top bar to send feedback.',
      },
      {
        id: 'stage-10b-security',
        chapter: 'feedback',
        target: 'feedback-button',
        route: ROUTES.overview,
        title: 'Security issues take a private path',
        body: 'Suspected vulnerabilities never belong in public feedback or issue trackers. Choose “Security Report” in the same form and the disclosure switches to a private channel: reports are encrypted at rest and routed exclusively to Hopper security reviewers, with their own severity and category fields. You receive a private reference ID to track the report without exposing its contents.',
        example: 'Found a way to read another workspace’s diagnoses? Report it as a Security Report with severity “broken access control” — not as a bug.',
        placement: 'bottom',
        introducedIn: 4,
        missingTargetHint: 'Use the speech-bubble button in the top bar, then switch the category to Security Report.',
      },
      {
        id: 'stage-10c-tracking',
        chapter: 'feedback',
        target: 'notifications-menu',
        route: ROUTES.overview,
        title: 'Tracking responses',
        body: 'The bell tracks replies and status updates on your feedback reports, and the Feedback Center lists every submission with its current state. Administrators see and manage reports across the workspace from the admin feedback queue — ordinary members see only their own. Nearby in the top bar: Help restarts this tour, and ⌘K opens the command palette.',
        example: 'Submit a bug on Monday, watch the bell — when a maintainer responds, the reply appears here with the report’s reference ID.',
        placement: 'bottom',
        missingTargetHint: 'Use the bell, help button, feedback button, and command palette in the top bar.',
      },

      // ── Chapter 7 · Personalization & Productivity ───────────────────────
      {
        id: 'stage-11a-theme',
        chapter: 'productivity',
        target: 'settings-appearance-card',
        route: ROUTES.settingsGeneral,
        title: 'Light, dark, or follow the system',
        body: 'Hopper offers Light, Dark, and System themes; System tracks your OS preference and flips automatically. Motion respects accessibility the same way: if your system requests reduced motion, Hopper drops spatial animations everywhere — including this tour — to simple fades, with no settings to hunt for.',
        example: 'Working late? Dark theme plus your OS night schedule means Hopper follows without a manual toggle.',
        action: 'Try each theme — the choice persists to your account.',
        placement: 'bottom',
        introducedIn: 4,
      },
      {
        id: 'stage-11b-palette',
        chapter: 'productivity',
        target: 'command-palette-button',
        route: ROUTES.overview,
        title: 'The command palette is the fast lane',
        body: 'Press ⌘K (or click the search field) to open the command palette: jump to any route, launch tours, open panels, and run actions without touching the mouse. Arrow keys move, Enter selects, Escape closes. Most repeat workflows — “open pipeline activity”, “restart guided tour” — are faster from the palette than from navigation.',
        example: '“⌘K → diag → Enter” puts you on Diagnoses from anywhere in the app.',
        action: 'Open it now with ⌘K and type “tour” — you will find this tour there too.',
        placement: 'bottom',
        introducedIn: 4,
        missingTargetHint: 'Open the command palette with ⌘K or the search field in the top bar.',
      },
      {
        id: 'stage-11-settings',
        chapter: 'productivity',
        target: 'settings-tabs',
        route: ROUTES.settingsGeneral,
        title: 'Account, members, security & billing',
        body: 'General, Members, Security, and Billing live here: profile and workspace metadata, roles and permissions, session security, and plan usage. Administrative controls render only for roles the backend actually authorizes — the UI hides what you cannot do, and the server enforces it regardless.',
        example: 'Inviting a teammate? Members → invite → assign the narrowest role that lets them work.',
        placement: 'bottom',
      },
      {
        id: 'stage-11b-tour-control',
        chapter: 'productivity',
        target: 'settings-tour-card',
        route: ROUTES.settingsGeneral,
        title: 'You control this tour',
        body: 'This card is mission control for guidance: see whether the tour is completed, skipped, or not started; restart it from any chapter; disable automatic feature tips (manual tours always stay available); or reset all onboarding state. When Hopper ships significant new features, the tour is versioned — you will be offered the new chapters, not forced to replay everything.',
        example: 'A new hire joins? Send them here — the tour starts from Chapter 1 and their progress is tracked per account.',
        placement: 'bottom',
        introducedIn: 4,
      },
      {
        id: 'stage-12-completion',
        chapter: 'productivity',
        target: 'tour-completion',
        route: ROUTES.overview,
        kind: 'completion',
        title: 'You’re ready to use Hopper',
        body: 'That completes the field tour. Pick your next step below — Hopper tailors it to what your workspace actually contains.',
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
        chapter: 'github',
        target: 'repo-sync-button',
        route: ROUTES.repositories,
        title: 'Why Hopper connects to GitHub',
        body: 'Hopper uses minimal identity OAuth scopes (read:user, user:email) to verify your account, and GitHub App webhooks to stream failed workflow logs and post sticky PR diagnoses.',
        placement: 'bottom',
        missingTargetHint: 'Use the Sync with GitHub button on the Repositories page or in your account menu to start synchronization.',
      },
      {
        id: 'gh-sync-action',
        chapter: 'github',
        target: 'repo-sync-button',
        route: ROUTES.repositories,
        title: 'Synchronize repositories',
        body: 'Click "Sync with GitHub" whenever you want to refresh your organizations and repositories into the active workspace. Hopper never initiates external auth without your click.',
        placement: 'bottom',
      },
      {
        id: 'gh-repo-list',
        chapter: 'github',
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
        chapter: 'intelligence',
        target: 'activity-feed',
        route: ROUTES.activity,
        title: 'Pipeline Activity feed',
        body: 'Each row represents a recorded CI workflow failure scoped to a repository. Filter by repository, time range, result, commit SHA, or branch.',
        placement: 'top',
      },
      {
        id: 'fail-filters',
        chapter: 'intelligence',
        target: 'activity-filters',
        route: ROUTES.activity,
        title: 'Categories, signatures & flakiness',
        body: 'Hopper normalizes volatile tokens (UUIDs, timestamps, line numbers) into SHA-256 failure signatures so recurring issues group together. Flakiness reflects how often a failure behaves inconsistently across retries and branches.',
        placement: 'bottom',
      },
      {
        id: 'fail-open-investigation',
        chapter: 'workflow',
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
        chapter: 'workflow',
        target: 'nav-investigations',
        route: ROUTES.investigations,
        title: 'Investigations workspace',
        body: 'Investigations lets you analyze a stored failure signature or paste a raw CI failure log for immediate root-cause diagnosis.',
        placement: 'right',
      },
      {
        id: 'diag-log-input',
        chapter: 'workflow',
        target: 'diagnose-log',
        route: ROUTES.investigations,
        title: 'Paste or select CI failure logs',
        body: 'Include stack traces, assertion errors, or exit codes (up to 500 KB). Hopper applies secret-scrubbing protections before storage or AI prompting, though you should still avoid pasting raw production credentials.',
        placement: 'top',
      },
      {
        id: 'diag-submit',
        chapter: 'workflow',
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
        chapter: 'github',
        target: 'api-runtime-health',
        route: ROUTES.integrations,
        title: 'API runtime & database health',
        body: 'Live health checks for PostgreSQL, coordination locks, and the durable queue outbox.',
        placement: 'bottom',
      },
      {
        id: 'int-services',
        chapter: 'github',
        target: 'connected-services',
        route: ROUTES.integrations,
        title: 'Honest integration states',
        body: 'Hopper distinguishes Verified from this browser, Configured server-side (credentials never reach the browser), and Not configured—never marking an integration active by assumption.',
        placement: 'top',
      },
      {
        id: 'int-settings',
        chapter: 'productivity',
        target: 'settings-tabs',
        route: ROUTES.settingsGeneral,
        title: 'Members, security & billing',
        body: 'Review workspace member roles, active GitHub session security guarantees, and plan usage limits across Settings.',
        placement: 'bottom',
      },
    ],
  },
};

/**
 * Deterministic chapter navigation math for a tour with `chapters`.
 * Returns, per chapter, the inclusive [startIndex, endIndex] range into `steps`.
 * Steps without a matching chapter id are ignored (they cannot be reached via
 * chapter navigation but remain reachable by linear stepping).
 */
export function computeChapterRanges(
  tour: Pick<TourDefinition, 'chapters' | 'steps'>
): Array<{ chapter: TourChapter; startIndex: number; endIndex: number }> {
  if (!tour.chapters || tour.chapters.length === 0) return [];
  const ranges: Array<{ chapter: TourChapter; startIndex: number; endIndex: number }> = [];
  for (const chapter of tour.chapters) {
    const indices = tour.steps
      .map((step, index) => ({ step, index }))
      .filter(({ step }) => step.chapter === chapter.id)
      .map(({ index }) => index);
    if (indices.length === 0) continue;
    const first = indices[0];
    const last = indices[indices.length - 1];
    // Contiguity guard: a chapter whose steps are scattered is still navigable,
    // but the range spans everything between its first and last step.
    ranges.push({ chapter, startIndex: first, endIndex: last });
  }
  return ranges;
}

/**
 * Index of the first step introduced after `completedVersion`, for tour
 * version upgrades: users who completed an older version are offered the new
 * material without replaying the entire tour.
 */
export function computeVersionUpgradeStartIndex(
  tour: Pick<TourDefinition, 'guidanceVersion' | 'steps'>,
  completedVersion: number
): number {
  if (completedVersion >= tour.guidanceVersion) return -1;
  const index = tour.steps.findIndex(
    (step) => typeof step.introducedIn === 'number' && step.introducedIn > completedVersion
  );
  return index;
}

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
