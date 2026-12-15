# Hopper Feedback Administration Guide

## Role Separation

Platform feedback administration is **not** granted by workspace ownership or workspace admin roles:
- `user_profiles.is_feedback_admin` (or `HOPPER_FEEDBACK_ADMIN_USER_IDS` allowlist) authorizes `/api/admin/feedback/**`.
- `user_profiles.is_security_reviewer` (or `HOPPER_SECURITY_REVIEWER_USER_IDS` allowlist) authorizes `/api/admin/security-reports/**`.
- Ordinary workspace admins receive `HTTP 403` on both administrative namespaces.
- General Feedback Admins receive `HTTP 403` on `/api/admin/security-reports/**`.

## Triage Workflow (`/admin/feedback`)

- **Inbox & Search**: Filter by category, status (`submitted`, `under_review`, `planned`, `in_progress`, `awaiting_user`, `resolved`, `closed`, `declined`), priority (`low`, `medium`, `high`, `critical`), or keyword search over title, description, and reference ID.
- **State & Duplicate Management**: `PATCH /api/admin/feedback/:id` updates status/priority/assignee/`duplicateOfId` inside an atomic database transaction, writes `feedback_status_history` and `feedback_audit_events`, and dispatches submitter notifications upon public status transitions.
- **Public Replies vs. Private Internal Notes**:
  - `visibility = 'public'` appears in the user's `/dashboard/feedback` thread and creates an in-app notification.
  - `visibility = 'internal_note'` is strictly excluded from `/api/feedback/:id` queries (`WHERE visibility = 'public'`) and never triggers user notifications.
- **Analytics**: `GET /api/admin/feedback/analytics` computes KPIs strictly over `feedback_submissions` (`security_reports` are completely excluded).
