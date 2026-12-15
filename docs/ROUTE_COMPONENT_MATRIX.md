# Hopper Route & Component Matrix (`ROUTE_COMPONENT_MATRIX.md`)

Authoritative mapping of authenticated routes, navigation placement, permissions, and frontend components.

| Route | Label | Nav Group | Access / Scope | Primary Component | Tour Target(s) (`data-tour`) |
|---|---|---|---|---|---|
| `/app/overview` | Overview | Workspace | Authenticated + Workspace | `OverviewPage` | `overview-health`, `overview-trends`, `getting-started-checklist` |
| `/app/repositories` | Repositories | Workspace | Authenticated + Workspace | `RepositoriesPage` | `repo-sync-button`, `repository-list` |
| `/app/repositories/:repositoryId` | Repository Detail | Workspace (nested) | Authenticated + Workspace | `RepositoryDetailPage` | — |
| `/app/activity` | Pipeline Activity | Workspace | Authenticated + Workspace | `ActivityPage` | `activity-feed`, `activity-filters` |
| `/app/failures/:failureId` | Failure Detail | Workspace (nested) | Authenticated + Workspace | `FailureDetailPage` | — |
| `/app/investigations` | Investigations | Workspace | Authenticated + Workspace | `InvestigationPage` | `diagnose-log`, `diagnose-submit`, `nav-investigations` |
| `/app/investigations/:signatureId` | Signature Detail | Workspace (nested) | Authenticated + Workspace | `InvestigationPage` | `diagnose-log`, `diagnose-submit` |
| `/app/diagnoses` | Diagnosis History | Workspace | Authenticated + Workspace | `DiagnosesPage` | `diagnoses-history` |
| `/app/trends` | Reliability | Workspace | Authenticated + Workspace | `TrendsPage` | `trends-overview` |
| `/app/integrations` | Integrations | Manage | Authenticated + Workspace | `IntegrationsPage` | `api-runtime-health`, `connected-services` |
| `/dashboard/feedback` | Feedback & Support | Manage | Authenticated User | `FeedbackCenterPage` | — |
| `/app/settings/general` | Settings (General) | Manage | Authenticated + Workspace (Admin for WS edit) | `SettingsPage` + `SettingsLayout` | `settings-tabs`, `settings-tour-card` |
| `/app/settings/members` | Members | Manage | Authenticated + Workspace (Owner/Admin for mutations) | `MembersPage` + `SettingsLayout` | `settings-tabs` |
| `/app/settings/billing` | Billing & Usage | Manage | Authenticated + Workspace (`NEXT_PUBLIC_ENABLE_SUBSCRIPTIONS` gated) | `BillingPage` + `SettingsLayout` | `settings-tabs` |
| `/app/settings/security` | Security | Manage | Authenticated + Workspace (Owner/Admin for audit logs) | `SecurityPage` + `SettingsLayout` | `settings-tabs` |
| `/admin/feedback` | Admin Triage | Bottom Shell (Conditional) | `user.isFeedbackAdmin` / `role` capability gated | `FeedbackAdminPage` | — |

## Persistent Application Shell Elements

- **Sidebar (`Sidebar.tsx`):** `hopper-logo`, `workspace-selector`, `sidebar-nav`, `nav-investigations`, Send Feedback button, conditional Admin Triage link, collapse toggle (`md+`), mobile slide-over drawer (`<md`).
- **Topbar (`Topbar.tsx`):** Mobile menu trigger, Workspace/Section/Detail breadcrumbs (`lg+`), Command Palette (`⌘K`), live API health pill, theme toggle (`light`/`dark`), Help button (`help-button`), Quick Feedback button, `NotificationsMenu` (`notifications-menu`), Account Menu (`user-menu`).
