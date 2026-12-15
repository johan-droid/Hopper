# Confidential Security Vulnerability Disclosure Architecture

## Isolation & Confidentiality Controls

Hopper segregates vulnerability reports into dedicated tables (`security_reports`, `security_report_messages`, `security_report_attachments`) and routes (`/api/security-reports`, `/api/admin/security-reports`):

1. **Encryption at Rest (AES-256-GCM)**:
   - Vulnerability descriptions, reproduction steps, impact analysis, Proof-of-Concept notes, messages, and image evidence are encrypted via `credential-crypto.ts` using `HOPPER_ENCRYPTION_KEY`.
   - When `HOPPER_ENCRYPTION_KEY` is unconfigured, endpoints **fail closed with HTTP 503 (`SECURITY_STORAGE_UNCONFIGURED`)** rather than storing plaintext.
2. **Evidence Immutability**:
   - Reporters can submit disclosures and append clarifying messages or attachments, but have no `PATCH`/`PUT`/`DELETE` routes to alter or erase previously recorded vulnerability details or audit events.
3. **Internal Discussion Boundary**:
   - `reviewer_internal` messages are strictly hidden from `/api/security-reports/:id` reporter responses (`WHERE visibility = 'reporter_and_reviewers'`).
4. **Sanitized Notifications & Audit Logs**:
   - `hopper_notifications` and `feedback_audit_events` store only reference IDs, status/severity codes, and non-sensitive action tags—never PoCs, vulnerability descriptions, or message bodies.
   - Opening a report in `/api/admin/security-reports/:id` automatically records a `security_report.viewed` audit event.
5. **Private Attachment Handling**:
   - Raster image uploads (`PNG`, `JPEG`, `WEBP` up to `2 MB`) are verified via binary magic bytes (`attachment-validator.ts`), rejecting fake extensions, path traversal filenames, SVG/HTML scripts, and oversized buffers.
   - Attachments are stored privately in PostgreSQL (encrypted text for security evidence, `BYTEA` for general bug screenshots) without third-party object storage dependencies, and served only through authenticated endpoints with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
   - **Operational Limitation**: Up to 5 attachments per ticket (`<= 2 MB` each) are stored inside PostgreSQL directly rather than an external object store to avoid unapproved external dependencies; configure an automated retention pruning job before high-volume attachment archival.
