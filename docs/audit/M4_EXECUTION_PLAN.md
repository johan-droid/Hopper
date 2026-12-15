# Hopper M4 Execution Plan (working checklist)

Baseline: `a7cf5721913f1e6ef677bd9957d31ba9de7938ab` · branch `main` · repo `johan-droid/Hopper`
Policy: staging verification only. No production deployment.

| # | Checkpoint | Priority | Status |
|---|---|---|---|
| 1 | Baseline reconciliation (recheck SEC/DB/BE/FE/UX/A11Y/OPS findings vs code) | Mandatory | DONE — report §3 written, 20 findings reclassified |
| 2 | M4-01 credential remediation (SEC-003) | P0 | IMPLEMENTED — local verified; prod rotation BLOCKED (operator) |
| 3 | M4-02 authentication/session assurance | P1 | DONE — doc created; live OAuth BLOCKED (credentials) |
| 4 | M4-03 dependency/supply-chain closure | P1 | DONE — prod audit 0; dev 18→9; doc created |
| 5 | M4-04 live GitHub staging verification | P1 | BLOCKED — no webhook secret/private key; contract tests green |
| 6 | M4-05 live AI provider verification | P1 | BLOCKED — all provider keys empty; failure-path contract tests green |
| 7 | M4-06 Stripe test-mode verification (if implemented) | P1 | BLOCKED — no Stripe keys; billing deliberately inactive (free tier); webhook auth contract tests green |
| 8 | M4-07 database recovery assurance | P1 | DONE — measured local drill (dump 217ms / restore 555ms, 38/38 tables, 0 RLS gaps); production PITR BLOCKED |
| 9 | M4-08 alert delivery + observability | P1 | DONE — dispatcher + migration 0023 + 7 tests; external channel BLOCKED (config) |
| 10 | M4-09 performance/capacity baseline | P2 | NOT STARTED |
| 11 | M4-10 URL state / frontend state consistency (FE-003) | P2 | DONE — `url-state.ts` wired into `OverviewPage`, `ActivityPage`, `DiagnosesPage`, `RepositoriesPage`, `RepositoryDetailPage` |
| 12 | M4-11 motion & interaction verification completion | P2 | DONE — `url-state-and-motion.spec.ts` covers dynamic reduced-motion, sort transition, collapsible rows |
| 13 | M4-12 accessibility assurance | P2 | DONE — `a11y.spec.ts` scans login, overview, settings, activity, diagnoses, investigations, repositories, trends, integrations (0 violations) |
| 14 | M4-13 full business workflow regression | Mandatory | NOT STARTED |
| 15 | Final maturity assessment | Mandatory | NOT STARTED |

Statuses: NOT STARTED · IN PROGRESS · BLOCKED · IMPLEMENTED · VERIFIED · ACCEPTED RISK

Per-checkpoint evidence and blockers are recorded in `docs/audit/M4_PRODUCTION_ASSURANCE_REPORT.md`.
