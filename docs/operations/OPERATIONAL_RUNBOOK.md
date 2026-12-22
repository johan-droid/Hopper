# Hopper — Operational & Production Reliability Runbook

**Service:** Hopper CI/CD Failure Diagnosis & Intelligence Platform  
**Architecture:** Vercel multi-service (Next.js frontend + Express container API), PostgreSQL 16 + pgvector, PostgreSQL durable outbox + Vercel Queues  
**Last Updated:** December 15, 2026  
**Status:** Local operations verified; production deployment and live integrations remain blocked on external credentials.

---

## 1. System Topology & Invariants

```text
GitHub Actions webhook
        │  HMAC-SHA256 verified, durable accept
        ▼
Express API (Vercel container) ──► PostgreSQL outbox (hopper_job_queue)
        │                                  │
        │                                  ▼
        │                         Vercel Queues push / worker
        │                                  │
        │                                  ▼
        │                    Parser → scrubber → fingerprinter
        │                                  │
        │                                  ▼
        │                    AI gateway (Groq → NVIDIA NIM → Anthropic → OpenAI)
        │                                  │
        ▼                                  ▼
Dashboard / API ◄──────────── PostgreSQL records + sticky PR comment
```

### Critical invariants

1. **No silent job loss.** Webhook acceptance writes to the durable outbox in the same transaction as delivery deduplication. Terminal failures land in `hopper_job_dead_letters`.
2. **Secrets before egress.** `SecretScrubber` runs before persistence and before any model call.
3. **Evidence over invention.** AI output is validated; deterministic fallback is labelled `isFallback` and never presented as a live model diagnosis.
4. **Tenant isolation.** Every API query is authorized against workspace membership. Database RLS is defense-in-depth for Supabase/PostgREST roles; pooled backend queries do not set a JWT claim.
5. **Production fails closed.** `AI_PROVIDER=mock` is rejected in production; `CRON_SECRET` unset returns `503` on the cron drain; missing mandatory secrets prevent startup.
6. **No retired infrastructure.** Redis, BullMQ, Cloudflare Workers/Pages, Wrangler, and Cloudflare Workers AI are not part of the runtime.

---

## 2. Infrastructure Pre-Flight & Health Checks

### Required dependencies

- PostgreSQL 16+ with `pgvector` (Supabase in production; Docker locally).
- Node.js 20+ (local verification used Node 24).
- Vercel project with the multi-service `vercel.json` configuration.
- GitHub App credentials and at least one live AI provider key for production.

### Health and metrics

```bash
# Public liveness/readiness (DB, coordination, queue probes)
curl -s http://localhost:3000/api/health | jq .

# Protected operational metrics (requires METRICS_TOKEN or CRON_SECRET)
curl -s -H "Authorization: Bearer $METRICS_TOKEN" \
  http://localhost:3000/api/metrics | jq .

# PostgreSQL + pgvector
docker exec -i hopper-postgres psql -U postgres -d hopper_db \
  -c "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';"

# Queue and dead-letter depth
docker exec -i hopper-postgres psql -U postgres -d hopper_db \
  -c "SELECT status, count(*) FROM hopper_job_queue GROUP BY status ORDER BY status;" \
  -c "SELECT count(*) AS dead_letters FROM hopper_job_dead_letters;"
```

`/api/metrics` returns process HTTP latency/status counts, database health, queue depth, dead letters, 24-hour AI gateway totals, computed alerts, and **proposed** SLO targets. It fails closed with `503` when no token is configured and `401` for an invalid bearer.

---

## 3. Database Migration & Schema Maintenance

Migrations are forward-only and idempotent; `backend/src/db/migrator.ts` applies every `.sql` file in order. Do not edit an applied migration.

```bash
npm --prefix backend run migrate
npm --prefix backend test tests/migrations.test.ts
```

Current range: `0001` through `0034_queue_processed_events_lease_and_recovery.sql`.

Key milestones:

- `0004`: workspace tables, membership role check, unique membership.
- `0005`/`0006`: RLS policies and non-recursive workspace helpers.
- `0008`: dedicated `hopper_app` runtime role and RLS hardening.
- `0010`: durable queue, dead letters, coordination locks.
- `0011`: denormalized `workspace_id` on leaf tables.
- `0016`: anonymous/authenticated grants revoked; infrastructure tables covered by RLS.
- `0017`/`0018`: audit/telemetry retention and revoked-token cleanup.
- `0019`/`0020`: feedback/security disclosures and auth identity linking.
- `0021`: extended retention for GitHub integration audit events, dead letters, and stale rate-limit rows; adds supporting indexes and `hopper_prune_extended_records(INT)`.
- `0031`: `user_profiles.age_attested_at` (COPPA age gate).
- `0032`: revokes `PUBLIC:EXECUTE` on custom functions, adds AI telemetry `hopper_app` write policies, adds 7 hot indexes & drops 2 duplicates (`BE-017`, `BE-018`, `BE-021`).
- `0033`: closes cross-tenant `NULL`-workspace repo insert & `user_profiles` privilege self-escalation under RLS (`BE-023`).
- `0034`: adds `in_flight`/`completed` status + lease recovery to `hopper_processed_events` (`BE-039`).

Retention is invoked by the authenticated cron drain (`/api/cron/queue-drain`) with a 90-day default. The function deletes in bounded batches (2,000 rows per table per call).

---

## 4. Incident Response Playbooks

### Playbook 1: GitHub webhook rejection (401 / 429 / 503)

1. Verify `GITHUB_APP_WEBHOOK_SECRET` matches the GitHub App configuration.
2. Check the database-backed rate limiter:
   ```sql
   SELECT * FROM hopper_rate_limits ORDER BY updated_at DESC LIMIT 10;
   ```
3. Check delivery deduplication:
   ```sql
   SELECT delivery_id, received_at FROM hopper_webhook_deliveries
   ORDER BY received_at DESC LIMIT 10;
   ```
   A duplicate delivery returns HTTP 200 with `duplicate_ignored`; this is expected.
4. If the API is returning `503`, inspect `/api/health` and the API logs for database/coordination failures.

### Playbook 2: AI provider outage or degradation

1. Inspect `/api/metrics` → `aiGateway24h` and `alerts` for failure rate/latency.
2. Check circuit breakers:
   ```sql
   SELECT provider_id, state, consecutive_failures, last_failure_at
   FROM ai_circuit_breakers ORDER BY provider_id;
   ```
3. The gateway fails over across configured providers. If all fail, deterministic diagnosis is returned with `isFallback: true`; the UI labels it explicitly.
4. Verify provider keys are server-side only. Never expose them to the browser or logs.
5. In production, `AI_PROVIDER=mock` is rejected at startup; do not attempt to “fix” an outage by selecting mock.

### Playbook 3: Queue stalls, expired leases, or dead letters

1. Inspect queue state:
   ```sql
   SELECT status, count(*), min(created_at) AS oldest
   FROM hopper_job_queue GROUP BY status;
   ```
2. Inspect expired locks and dead letters:
   ```sql
   SELECT * FROM hopper_diagnosis_locks WHERE expires_at < NOW();
   SELECT id, job_id, queue_name, attempts, last_error, created_at
   FROM hopper_job_dead_letters ORDER BY created_at DESC LIMIT 20;
   ```
3. Run the authenticated backstop drain:
   ```bash
   curl -s -H "Authorization: Bearer $CRON_SECRET" \
     https://<host>/api/cron/queue-drain | jq .
   ```
   The response includes `reaped`, `claimed`, `completed`, `failed`, `deferred`, `retentionPruned`, `extendedRetentionPruned`, queue metrics, and dead-letter count.
4. Re-drive a dead letter only after identifying the root cause; preserve the original payload and error for audit.

### Playbook 4: PostgreSQL connection pool saturation

1. Check active connections and long-running queries:
   ```sql
   SELECT count(*), state FROM pg_stat_activity GROUP BY state;
   SELECT pid, now() - query_start AS duration, query
   FROM pg_stat_activity WHERE state <> 'idle'
   ORDER BY duration DESC LIMIT 5;
   ```
2. Keep the application pool below PostgreSQL `max_connections` (default 100).
3. Check `/api/metrics` for database latency and HTTP 5xx alerts.

### Playbook 5: Suspected cross-tenant access

1. Treat as a security incident; preserve logs and request ids.
2. Verify the route uses `tenant-access.ts` checks and workspace-scoped queries.
3. Run the tenant isolation suites:
   ```bash
   npm --prefix backend test tests/security-tenant-isolation.test.ts tests/rls-coverage.test.ts
   ```
4. Do not rely on frontend route guards as a security boundary.

---

## 5. Backup, Restore, and Disaster Recovery

### Proposed objectives (not yet production-verified)

- **RPO:** ≤ 24 hours for standard plans; ≤ 5 minutes with Supabase PITR.
- **RTO:** ≤ 1 hour for a full restore into a replacement database.
- **Backups:** daily automated snapshots plus provider PITR where available.
- **Retention:** align backup retention with the 90-day operational retention policy and contractual requirements.

### Local restore drill — December 15, 2026 (executed)

Command shape:

```bash
docker exec hopper-postgres pg_dump -U postgres -d hopper_db -Fc -f /tmp/hopper_drill.dump
docker exec hopper-postgres psql -U postgres -d postgres -c "CREATE DATABASE hopper_restore_drill;"
docker exec hopper-postgres pg_restore -U postgres -d hopper_restore_drill --no-owner --no-privileges /tmp/hopper_drill.dump
```

Measured result against the local development database:

| Check | Result |
|---|---|
| Dump time | 202 ms |
| Restore time | 531 ms |
| Dump size | 594,328 bytes |
| Public tables restored | 38 |
| RLS-enabled tables | 38 |
| `pgvector` extension | present |
| `hopper_prune_extended_records` | present |
| Row counts | workspaces 899, repositories 158, workflow_failures 79, diagnostic_reports 79 |

The disposable database and dump were removed after verification. This proves the dump/restore procedure and schema integrity on local PostgreSQL; it does **not** prove production Supabase PITR, credential recovery, or RTO under production volume. Those remain blocked on production access.

### Production restore procedure (to execute when access exists)

1. Create an isolated replacement database/project.
2. Restore the latest snapshot or PITR point.
3. Run `npm --prefix backend run migrate` to confirm schema compatibility.
4. Verify `/api/health`, `/api/metrics`, queue depth, and a read-only tenant query.
5. Rotate any credentials exposed during the incident.
6. Record actual RPO/RTO and integrity checks in this runbook.

---

## 6. Observability and SLOs

- **Structured logs:** one JSON line per API request (`event: http_request`, request id, method, path, status, duration). Query strings and bodies are not logged.
- **Metrics:** `/api/metrics` (protected) exposes process HTTP metrics, DB health, queue/dead-letter depth, AI gateway 24h totals, and alerts.
- **Correlation:** `x-request-id` is returned on responses and included in logs.
- **Proposed SLOs:** API availability 99.5% rolling 30 days; webhook durable-accept p95 < 500 ms; queue processing age p95 < 5 minutes; zero silent job loss; zero cross-tenant exposure. These are targets, not measured guarantees.
- **Alerting:** the metrics payload computes warnings for failed jobs, dead letters, 5xx responses, AI failure rate, and database health. A production alert delivery channel (email/Slack/PagerDuty) is **not configured**; this is an open P1 task.

---

## 7. Routine Verification

| Task | Command | Current result |
|---|---|---|
| Backend typecheck | `npm --prefix backend run lint` | clean |
| Frontend typecheck | `npm --prefix frontend run lint` | clean |
| Backend tests | `npm test` | 68 files / 530 tests passed |
| Frontend tests | `npm run test:frontend` | 15 files / 116 tests passed |
| Browser E2E | `npm --prefix frontend run test:e2e` | green in CI on `main` (`b64210b`) |
| Production build | `npm run build` | clean |
| Migration idempotency | `npm --prefix backend run migrate` ×2 | clean |
| Environment preflight | `npm run doctor` | run before deployment |

---

## 8. Deployment and Rollback

- Deployment is performed by Vercel Git integration; CI is verification-only.
- Rollback: use `docs/deployment/VERCEL_ROLLBACK_RUNBOOK.md`; do not rewrite published git history.
- Production deployment, live GitHub App/AI calls, and Supabase PITR remain **BLOCKED** on external credentials and approval.
