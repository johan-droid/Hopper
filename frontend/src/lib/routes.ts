import {
  Activity,
  BookOpen,
  Cog,
  GitBranch,
  LayoutDashboard,
  MessageSquarePlus,
  Plug,
  Search,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const ROUTES = {
  landing: '/',
  login: '/login',
  signup: '/signup',
  overview: '/app/overview',
  repositories: '/app/repositories',
  repository: (id: string) => `/app/repositories/${encodeURIComponent(id)}`,
  activity: '/app/activity',
  failure: (failureId: string) => `/app/failures/${encodeURIComponent(failureId)}`,
  investigations: '/app/investigations',
  investigation: (signatureId: string) => `/app/investigations/${encodeURIComponent(signatureId)}`,
  diagnoses: '/app/diagnoses',
  trends: '/app/trends',
  integrations: '/app/integrations',
  settings: '/app/settings',
  settingsGeneral: '/app/settings/general',
  members: '/app/settings/members',
  security: '/app/settings/security',
  feedback: '/dashboard/feedback',
  adminFeedback: '/admin/feedback',
} as const;

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  description: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** The daily developer loop stays in the primary navigation. */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { to: ROUTES.overview, label: 'Overview', icon: LayoutDashboard, end: true, description: 'Triage failures and recurring signatures' },
      { to: ROUTES.investigations, label: 'Investigations', icon: Search, description: 'Diagnose a pasted CI log or open a signature' },
      { to: ROUTES.repositories, label: 'Repositories', icon: GitBranch, description: 'Connected repositories and sync health' },
      { to: ROUTES.trends, label: 'Reliability', icon: TrendingUp, description: 'Patterns and flaky failure trends' },
    ],
  },
  {
    label: 'More',
    items: [
      { to: ROUTES.activity, label: 'Pipeline Activity', icon: Activity, description: 'Recorded workflow failures' },
      { to: ROUTES.diagnoses, label: 'Diagnosis History', icon: BookOpen, description: 'Past diagnoses' },
    ],
  },
];

/** Secondary configuration, support, and admin surfaces live in the utility menu. */
export const UTILITY_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Manage',
    items: [
      { to: ROUTES.integrations, label: 'Integrations', icon: Plug, description: 'GitHub, Slack, AI, and service status' },
      { to: ROUTES.members, label: 'Members', icon: Users, description: 'Workspace membership and roles' },
      { to: ROUTES.feedback, label: 'Feedback & Support', icon: MessageSquarePlus, description: 'Submit bugs, requests, and track responses' },
      { to: ROUTES.settingsGeneral, label: 'Settings', icon: Cog, description: 'Profile and workspace settings' },
      { to: ROUTES.security, label: 'Security', icon: ShieldCheck, description: 'Security disclosures, sessions, and access information' },
    ],
  },
];

export const ALL_NAV_GROUPS: NavGroup[] = [...NAV_GROUPS, ...UTILITY_NAV_GROUPS];

/** Sub-navigation shared by every settings route. */
export const SETTINGS_TABS = [
  { to: ROUTES.settingsGeneral, label: 'General' },
  { to: ROUTES.members, label: 'Members' },
  { to: ROUTES.security, label: 'Security' },
] as const;
