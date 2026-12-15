# Dependency & Supply-Chain Remediation (`DEPENDENCY_REMEDIATION.md`)

**Checkpoint:** `M4-03`  
**Audit Command:** `npm audit --omit=dev --json`  
**Result:** `0` Critical, `0` High, `2` Moderate (`@vercel/queue` / `minimatch`)

---

## 1. Production Dependency Advisories

| Package | Severity | Vulnerable Range | Path | Runtime Exploitability in Hopper | Disposition |
|---|---|---|---|---|---|
| `minimatch` | Moderate | `7.0.0 - 11.0.7` | `backend` → `@vercel/queue` → `minimatch` | **Low / Not reachable from untrusted input:** Hopper does not pass user-controlled strings into `minimatch` globs; `@vercel/queue` is used solely for Vercel Queues push transport. | **ACCEPTED RISK (monitored)** — `npm audit` fix proposes a semver-major downgrade to `@vercel/queue@0.1.1`. Upgrade once upstream `@vercel/queue` ships a patched `minimatch` dependency. |
| `@vercel/queue` | Moderate | `>=0.1.2` | Direct dependency (`backend/package.json`) | Transitive `minimatch` advisory above. | **ACCEPTED RISK (monitored)** |

---

## 2. CI / Supply-Chain Hygiene (`.github/workflows/ci.yml`)

- **Least-Privilege Token:** Top-level `permissions: contents: read`.
- **Deterministic Installs:** Uses `npm ci` with locked `package-lock.json`.
- **Automated Security Gates:** Auth-storage static grep check, `pgvector/pgvector:pg16` migration idempotency, unit/integration tests, and Playwright E2E.
- **Hardening Recommendation:** Third-party actions (`actions/checkout@v4`, `actions/setup-node@v4`) use major-version tags; pinning to immutable commit SHAs is recommended for M5.
