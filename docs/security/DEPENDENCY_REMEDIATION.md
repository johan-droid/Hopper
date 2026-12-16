# Dependency & Supply-Chain Remediation (`DEPENDENCY_REMEDIATION.md`)

**Checkpoint:** `M4-03`  
**Audit Command:** `npm audit --omit=dev --json`  
**Result:** `0` Critical, `0` High, `0` Moderate (`@vercel/queue` and its transitive `minimatch` dependency were removed when consolidating onto the PostgreSQL outbox).

---

## 1. Production Dependency Advisories

No known vulnerabilities remain in production dependencies (`npm audit --omit=dev --audit-level=high` and `npm audit --omit=dev` both exit `0`).

---

## 2. CI / Supply-Chain Hygiene (`.github/workflows/ci.yml`)

- **Least-Privilege Token:** Top-level `permissions: contents: read`.
- **Deterministic Installs:** Uses `npm ci` with locked `package-lock.json`.
- **Automated Security Gates:** Auth-storage static grep check, `pgvector/pgvector:pg16` migration idempotency, unit/integration tests, and Playwright E2E.
- **Hardening Recommendation:** Third-party actions (`actions/checkout@v4`, `actions/setup-node@v4`) use major-version tags; pinning to immutable commit SHAs is recommended for M5.
