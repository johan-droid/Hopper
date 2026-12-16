# Hopper Dashboard Transformation (`DASHBOARD_REDESIGN.md`)

> **Historical design snapshot (December 2026):** records the dashboard/tour redesign. It mentions the former `BillingPage.tsx`, which has been removed — Hopper is free and has no billing UI.

## Summary

Hopper's authenticated application shell and product routes implement a unified engineering console built on Next.js 16 (App Router) + React 19, Tailwind CSS, TanStack Query v5, and Zustand.

## Key Architectural & Visual Pillars

1. **Brand Identity & Surfaces (`Sidebar.tsx`, `Topbar.tsx`, `globals.css`):**
   - `HopperMark` pixel-art grasshopper SVG tile in the collapsible sidebar header, Welcome modal, and tour completion card.
   - Botanical emerald (`--accent`) paired with crisp dark graphite surfaces and warm light-mode surfaces (`.light`), maintaining readable contrast and `tabular-nums` alignment across telemetry tables and charts.
2. **Consistent Application Shell:**
   - **Sidebar (`Sidebar.tsx`):** Collapsible on desktop, slide-over drawer on mobile (`<768px`), workspace switcher + workspace creation modal, grouped navigation (`Workspace`, `Manage`), feedback trigger, and permission-gated Admin Triage link.
   - **Topbar (`Topbar.tsx`):** Workspace → Section → Detail breadcrumbs (`lg+`), `⌘K` command palette trigger, live `/api/health` status indicator, light/dark theme switcher, Help & Guided Onboarding hub trigger, Feedback modal trigger, `NotificationsMenu`, and GitHub-authenticated user menu.
3. **Real-Data Product Views:**
   - Overview health & 7/14/30-day trend aggregations (`OverviewPage.tsx`), repository sync & detail (`RepositoriesPage.tsx`, `RepositoryDetailPage.tsx`), filtered workflow failures & secret-scrubbed logs (`ActivityPage.tsx`, `FailureDetailPage.tsx`), SHA-256 signature & ad-hoc AI diagnosis (`InvestigationPage.tsx`, `DiagnosesPage.tsx`), reliability trends (`TrendsPage.tsx`), live runtime & integration checks (`IntegrationsPage.tsx`), feedback center & encrypted security disclosures (`FeedbackCenterPage.tsx`, `FeedbackAdminPage.tsx`), and settings (`SettingsPage.tsx`, `MembersPage.tsx`, `SecurityPage.tsx`, `BillingPage.tsx`).
4. **Interactive 13-Stage System Tour:**
   - Guided spotlight tour with 3 entry points (new-user auto-welcome, Help hub, and `Settings → General → System Tour & Guidance`), viewport-safe positioning, input-aware keyboard guards, optional non-mutating checkpoints with skip, a context-aware completion action derived from workspace repositories/failures/diagnoses, and user-scoped `/api/onboarding` + per-user checkpoint persistence.
