import type { PermissionGroupData } from './types/auth';

/**
 * Source-verified permission disclosure model for Hopper.
 *
 * Every entry maps directly to actual backend source code:
 * - Account OAuth scopes: backend/src/lib/github/user-auth.ts (`scope: 'read:user,user:email'`)
 * - GitHub App endpoints:
 *   - backend/src/lib/github/log-fetcher.ts (GET jobs, logs, commits, contents)
 *   - backend/src/lib/github/pr-reporter.ts (GET/POST/PATCH PR comments, POST check-runs, POST rerun-failed-jobs)
 *
 * Repository integration is NEVER granted during sign-in; it requires a
 * separate GitHub App installation controlled by the user on GitHub.
 */
export const GITHUB_PERMISSION_GROUPS: readonly PermissionGroupData[] = [
  {
    id: 'account',
    title: 'Account authentication',
    subtitle: 'Requested during sign-in via GitHub OAuth Web Application flow.',
    authorityBadge: 'Granted at sign-in',
    entries: [
      {
        id: 'read-user',
        label: 'GitHub identity & profile',
        scopeOrCapability: 'read:user',
        purpose: 'Verify your account ID, handle, display name, avatar, and public company/location.',
        access: 'read',
        requirement: 'required',
      },
      {
        id: 'user-email',
        label: 'Email addresses',
        scopeOrCapability: 'user:email',
        purpose: 'Resolve a verified primary email address for safe account identification and linkage.',
        access: 'read',
        requirement: 'required',
      },
    ],
    note: 'Hopper does not request repository write scopes, private repo contents, or admin org scopes during sign-in.',
  },
  {
    id: 'repository',
    title: 'Repository integration',
    subtitle: 'Separate capability granted only when you install the Hopper GitHub App on chosen repos.',
    authorityBadge: 'Not granted at sign-in',
    entries: [
      {
        id: 'repo-metadata',
        label: 'Repository & commit context',
        scopeOrCapability: 'Metadata & contents',
        purpose: 'Read commit metadata and referenced source context to ground CI diagnoses.',
        access: 'read',
        requirement: 'separate',
      },
      {
        id: 'workflow-logs',
        label: 'Workflow jobs & CI logs',
        scopeOrCapability: 'Actions',
        purpose: 'Fetch failed job metadata and workflow logs, scrub secrets, and fingerprint errors.',
        access: 'read',
        requirement: 'separate',
      },
      {
        id: 'pr-comments-checks',
        label: 'PR comments & check annotations',
        scopeOrCapability: 'Pull requests & Checks',
        purpose: 'Update one sticky diagnostic comment on PRs and publish check-run annotations.',
        access: 'write',
        requirement: 'separate',
      },
      {
        id: 'rerun-jobs',
        label: 'Re-run failed workflow jobs',
        scopeOrCapability: 'Actions (re-run)',
        purpose: 'Allow optional user-triggered retries of failed GitHub Actions jobs.',
        access: 'write',
        requirement: 'optional',
      },
    ],
  },
] as const;
