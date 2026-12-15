# Hopper Feedback & Bug Reporting System

## Overview

Hopper provides a native, integrated feedback, bug reporting, feature request, notification, and private security disclosure workflow across all authenticated views.

## User Entry Points

- **Topbar Trigger (`Send feedback`)**: Persistent icon button in `Topbar.tsx` opening `FeedbackWidget`.
- **Sidebar Launcher (`Send Feedback`)**: Direct trigger inside the desktop/mobile navigation drawer (`Sidebar.tsx`).
- **Feedback Center (`/dashboard/feedback`, `/app/feedback`)**: Dedicated workspace to browse submitted tickets (`HP-FB-...`), view status transitions, inspect approved diagnostic metadata, attach additional raster screenshots, post clarifications, and review private security disclosures (`HP-SEC-...`).
- **In-App Notifications (`NotificationsMenu`)**: Bell dropdown in `Topbar.tsx` backed by `hopper_notifications` with atomic deduplication and read/mark-all-read persistence.

## Feedback Categories

1. `bug_report`: Captures title, priority, affected route, description, optional reproduction steps, expected/actual behavior, opt-in sanitized diagnostic metadata, and validated raster screenshot attachments (`<= 2 MB`).
2. `feature_request`: Captures problem statement ("What problem should this solve?") alongside description and priority.
3. `general_feedback`, `improvement`, `performance`: Streamlined fields tuned for direct engineering triage.
4. `security_report`: Routed through `SecurityReportForm` -> `POST /api/security-reports` rather than `/api/feedback` (direct attempts to post `security_report` to `/api/feedback` return `HTTP 400`).

## Non-Sensitive Bug Diagnostic Metadata

When the user opts into attaching bug diagnostics, `collectSafeDiagnosticContext` captures only allowlisted runtime context:
- `appVersion`, `browser`, `os`, `route` (pathname only — no query parameters or hash tokens), `timestamp`, and `workspaceId`.
- Passwords, authentication tokens, session cookies, request headers, environment variables, and automatic screenshots are **never** collected.
- Users inspect the exact serialized JSON payload inside `FeedbackWidget` and can uncheck collection prior to submission.
