# Hopper — Technical Documentation System (docs/README.md)

Welcome to the **Hopper Technical Documentation System**. This directory is the authoritative repository of technical knowledge, architectural decisions, operational runbooks, and project tracking for Hopper.

---

## 1. Documentation Architecture & Directory Map

```text
docs/
├── README.md                           # This navigation index
│
├── onboarding/                         # Progressive 17-doc developer tour & architecture diagrams
│   ├── README.md                       # Onboarding index & recommended reading order
│   ├── 01_START_HERE.md                # 5-minute orientation & core mental models
│   ├── FIRST_DAY_GUIDE.md              # Hands-on Day-1 setup & walkthrough
│   └── QUICK_REFERENCE.md              # Commands, core files, API prefixes & env vars
│
├── product/
│   └── VISION.md                       # Mission, core value prop, tiers, non-goals
│
├── architecture/
│   ├── SYSTEM_OVERVIEW.md              # High-level architecture, event flows, delivery guarantees
│   ├── ARCHITECTURE.md                 # Frontend and backend subsystems, queue and parser details
│   ├── DATA_MODEL.md                   # Database schema, ERD, migrations 0001-0034, RLS policies
│   ├── STATE_MANAGEMENT.md             # Server/client/auth/URL/form state ownership and cache lifecycle
│   ├── DATA_PROVENANCE.md              # Real-data provenance matrix for every authenticated route
│   ├── INTEGRATIONS.md                 # GitHub App, Groq, NVIDIA NIM, Vercel, and AI providers
│   └── AI_GATEWAY.md                   # Multi-provider AI gateway, routing, resilience, and orchestrator
│
├── development/
│   ├── GETTING_STARTED.md              # Prerequisites, local setup, Docker, and developer scripts
│   ├── DEVELOPMENT_GUIDELINES.md       # Coding conventions, API standards, and migration policies
│   ├── TESTING.md                      # Vitest suites, Playwright E2E, simulations, and SDLC runner
│   ├── REPOSITORY_MAINTENANCE.md       # Repeatable repo hygiene, CI checks, and cleanup rules
│   └── CONTRIBUTING.md                 # Branch strategy, PR checklist, and commit conventions
│
├── project/
│   ├── CURRENT_STATE.md                # Authoritative implementation status, test ledger, blockers
│   ├── ROADMAP.md                      # Phased engineering roadmap and milestones
│   ├── TASKS_AND_GAPS.md               # Actionable tasks, priorities, acceptance criteria
│   └── KNOWN_ISSUES.md                 # Defect register, post-mortems, and active limitations
│
├── security/
│   └── SECURITY_OVERVIEW.md            # Threat model, tenant isolation, secret scrubbing, auth
│
├── audit/                              # Backend 13-phase audit package & historical snapshots
│   ├── backend/                        # Authoritative 13-phase audit reports (MASTER_BACKEND_AUDIT.md, etc.)
│   ├── COMPLETE_APPLICATION_AUDIT.md   # Whole-application findings and verdict
│   ├── DATABASE_MATURITY_AUDIT.md      # Schema, RLS, transactions, lifecycle
│   ├── SECURITY_AUDIT.md               # Findings SEC-001..008 with runtime proof
│   ├── FRONTEND_UX_ACCESSIBILITY_AUDIT.md
│   └── ENGINEERING_MATURITY_AND_IMPLEMENTATION_PLAN.md  # P0–P3 programme
│
├── engineering/
│   └── REPOSITORY_CLEANUP_BASELINE.md  # Cleanup baseline metrics & deletion register
│
├── design/                             # Design system and motion contract
│   ├── HOPPER_DESIGN_SYSTEM.md
│   ├── HOPPER_MOTION_SYSTEM.md
│   ├── MOTION_IMPLEMENTATION_AUDIT.md
│   └── MOTION_VERIFICATION_REPORT.md
│
├── decisions/
│   └── ADR_INDEX.md                    # Architecture Decision Records (ADR-001 through ADR-007)
│
├── deployment/                         # Deployment runbooks and configuration registers
│   ├── VERCEL_DEPLOYMENT_RUNBOOK.md    # Production deployment step-by-step
│   ├── VERCEL_ROLLBACK_RUNBOOK.md      # Emergency rollback procedures
│   ├── VERCEL_ENVIRONMENT_VARIABLES.md # Complete environment variable register
│   ├── VERCEL_COST_AND_LIMITS.md       # Quotas, Hobby limits, and upgrade triggers
│   └── VERCEL_SETUP.md                 # Setup from zero guide
│
├── ROUTE_COMPONENT_MATRIX.md           # Authenticated route -> component -> tour-target map
├── SYSTEM_TOUR.md                      # 7-chapter interactive tour architecture & lifecycle
│
├── feedback/
│   ├── FEEDBACK_SYSTEM.md              # Feedback & security-report submission workflows
│   ├── SECURITY_DISCLOSURE.md          # Private vulnerability disclosure intake
│   ├── ADMIN_GUIDE.md                  # Feedback triage & admin review guide
│   └── DATABASE_SCHEMA.md              # Feedback & disclosure tables/policies
│
├── accessibility/
│   └── ACCESSIBILITY_ASSURANCE.md      # Keyboard, contrast, reduced-motion, and axe coverage
│
└── operations/
    └── OPERATIONAL_RUNBOOK.md          # Production operations, monitoring, and incident response
```

---

## 2. Reading Paths

### For AI Coding Agents
1. Begin with [`AGENTS.md`](../AGENTS.md) in the repository root.
2. Review [`CURRENT_STATE.md`](project/CURRENT_STATE.md) for current implementation evidence and blockers.
3. Review [`SYSTEM_OVERVIEW.md`](architecture/SYSTEM_OVERVIEW.md), [`DATA_MODEL.md`](architecture/DATA_MODEL.md), and [`STATE_MANAGEMENT.md`](architecture/STATE_MANAGEMENT.md) before making structural changes.
4. Read the latest programme audit in [`audit/`](audit/) and verify all work against [`TESTING.md`](development/TESTING.md).
5. Use [`DATA_PROVENANCE.md`](architecture/DATA_PROVENANCE.md) before adding any business-facing UI value; no fabricated metrics are permitted.

### For Human Developers & Contributors
1. Begin with [`onboarding/01_START_HERE.md`](onboarding/01_START_HERE.md) (or the full [`docs/onboarding/`](onboarding/README.md) tour) and [`FIRST_DAY_GUIDE.md`](onboarding/FIRST_DAY_GUIDE.md), alongside root [`README.md`](../README.md).
2. Follow [`GETTING_STARTED.md`](development/GETTING_STARTED.md) or [`12_LOCAL_DEVELOPMENT_GUIDE.md`](onboarding/12_LOCAL_DEVELOPMENT_GUIDE.md) to set up your local development environment.
3. Consult [`DEVELOPMENT_GUIDELINES.md`](development/DEVELOPMENT_GUIDELINES.md), [`CONTRIBUTING.md`](development/CONTRIBUTING.md), and [`14_CONTRIBUTION_GUIDE.md`](onboarding/14_CONTRIBUTION_GUIDE.md) when preparing changes.
4. Follow [`REPOSITORY_MAINTENANCE.md`](development/REPOSITORY_MAINTENANCE.md) for repository hygiene checks, cleanup rules, and documentation governance (see [`ROUTE_COMPONENT_MATRIX.md`](ROUTE_COMPONENT_MATRIX.md) and [`SYSTEM_TOUR.md`](SYSTEM_TOUR.md) for frontend routes and guided-tour mapping).

---

## 3. Documentation Governance & Maintenance

1. **Single Source of Truth:** Never maintain multiple competing versions of documentation. If an architectural decision changes, update the relevant file in `docs/architecture/` and append a record in `docs/decisions/ADR_INDEX.md`.
2. **Evidence-Based Documentation:** Document the codebase as it actually exists, not an imagined or planned version. Clearly mark planned capabilities as `[PLANNED]`.
3. **No Transient Clutter:** Do not commit temporary meeting notes, personal to-do scratchpads, or unverified progress reports to root or `docs/`.
