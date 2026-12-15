# Hopper — Disaster Recovery Runbook (`DISASTER_RECOVERY.md`)

> **Checkpoint:** M4-07 · **Scope:** procedure + **measured local staging-grade drill** (below).
> **Production Supabase PITR: UNVERIFIED — BLOCKED** on project access (TASK-002/308). No production
> recovery was executed and none is authorized by this document.

## 1. Backup posture

| Layer | Status | Detail |
|---|---|---|
| Local/dev backups | **Verified (drill §3)** | `pg_dump -Fc` of full `hopper_db` |
| Production backups | **UNVERIFIED** | Supabase default: daily full + WAL archiving (PITR) — must be confirmed in the Supabase project settings (Backups tab) by an operator; **do not assume PITR is enabled because it is documented as available** |
| Retention (application data) | Verified in schema | Migrations `0017`/`0021`: 90-day bounded pruning via `hopper_prune_extended_records` for telemetry, audit logs, AI gateway rows, GitHub audit events, dead letters, stale rate limits |
| Backup retention (infra) | Operator action | Configure Supabase backup retention/PITR window per contract (blocker §6) |

**RPO targets:** ≤ 24 h (full daily) with PITR → minutes. **Measured local RPO:** time since last
manual dump (operator-controlled). Production RPO: **UNVERIFIED** until PITR is confirmed and a
point-in-time restore is exercised.

**RTO target:** ≤ 1 h for full restore. **Measured local RTO:** restore **555 ms** + validation
**< 2 s** on the drill dataset (§3) — this proves the *procedure*, not production-scale RTO.

## 2. Backup procedure

```bash
# Full logical backup (inside the Postgres container / Cloud SQL / Supabase CLI equivalent)
docker exec hopper-postgres pg_dump -U postgres -d hopper_db -Fc -f /tmp/hopper_$(date +%F).dump
# Copy off-host immediately:
docker cp hopper-postgres:/tmp/hopper_$(date +%F).dump ./backups/
```

**Backup verification (run every backup):**
```bash
pg_restore --list ./backups/hopper_$(date +%F).dump | head     # archive readable?
# then a trial restore into a scratch DB (§3) — an untested backup is not a backup
```

## 3. Measured recovery exercise — December 15, 2026 (executed, local staging-grade)

| Step | Command | Result |
|---|---|---|
| Dump | `pg_dump -U postgres -d hopper_db -Fc` | **217 ms**, 640,704 bytes |
| Restore | `pg_restore -d m4_restore_drill --no-owner --no-privileges` | **555 ms** |
| Validation | queries below | **all passed** |

Validation output (restored database):

```
tables=38                rls_enabled=38          tables_missing_rls=0
foreign_keys=54          indexes=130
hopper_app_role=1        prune_fn=1
queue_rows=7             dead_letters=0
workspaces=983           user_profiles=922
workflow_failures=85     diagnostic_reports=85
```

Scope note: this drill used a **disposable local PostgreSQL 16 (pgvector) container** with the
identical schema as production. It proves schema integrity, RLS configuration, role presence,
constraint/index presence, and business-record round-trip. It does **not** prove production PITR,
cross-region restore, or RTO under production volume (§6).

## 4. Restore procedure (any environment)

```bash
# 1. Stop writers (scale backend/worker to 0; Vercel: pause deployments)
# 2. Create target database
docker exec hopper-postgres psql -U postgres -d postgres -c "CREATE DATABASE hopper_restore;"
# 3. Restore (no-owner for managed environments; with-owner only for self-managed)
docker exec hopper-postgres pg_restore -U postgres -d hopper_restore \
  --no-owner --no-privileges /backups/hopper_<date>.dump
# 4. Re-assert runtime role + credentials (SEC-003 / M4-01)
HOPPER_APP_PASSWORD=<from secret store> npm run migrate      # idempotent; provisions hopper_app
# 5. Point DATABASE_URL / DIRECT_URL at the restored DB (secret store), restart services
```

**Production Supabase point-in-time restore:** use the Supabase dashboard → Backups →
*Point in Time Recovery* → choose timestamp ≤ target RPO → create restore project → validate
(§5) → repoint `DATABASE_URL`/`DIRECT_URL` → run `npm run migrate` → release. Record actual
elapsed time; it becomes the production RTO evidence.

## 5. Post-restore validation checklist (automated where possible)

```sql
-- schema + security posture
SELECT count(*) FROM pg_tables WHERE schemaname='public';                      -- expect 38
SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity;         -- expect 0
SELECT count(*) FROM pg_constraint WHERE contype='f';                          -- expect 54
-- business integrity
SELECT (SELECT count(*) FROM workflow_failures) AS failures,
       (SELECT count(*) FROM diagnostic_reports) AS diagnoses,
       (SELECT count(*) FROM hopper_job_queue) AS queued,
       (SELECT count(*) FROM hopper_job_dead_letters) AS dead;
-- queue/outbox consistency: queued + dead + completed ≈ ingested failures
-- tenant integrity
SELECT count(*) FROM workspaces w LEFT JOIN workspace_members m ON m.workspace_id=w.id
  WHERE m.id IS NULL;                                                          -- orphaned members?
```

Then: `npm test` (includes RLS coverage + runtime-role probes) against the restored DB,
`npm run doctor`, and a smoke login.

**Credential restoration:** all secrets come from the platform secret store (Vercel env), never
from the dump (dumps contain no application secrets). After restore: `JWT_SECRET`,
`HOPPER_ENCRYPTION_KEY`, `GITHUB_APP_*`, `STRIPE_*`, `HOPPER_APP_PASSWORD` (§4 step 4) must be
re-confirmed present; rotate `hopper_app` password per
`docs/security/CREDENTIAL_ROTATION_RUNBOOK.md` if the restored environment is new.

## 6. Blockers (production recovery remains UNVERIFIED until closed)

1. **Supabase project access** (TASK-002): confirm PITR enabled, retention window, and restore
   project workflow; execute one authorized staging/production-project restore and record real
   RPO/RTO. — **BLOCKED (operator credentials)**
2. **DNS/service recovery dependencies:** `app.hopper.dev` (Vercel), Supabase pooler URL, GitHub
   App webhook URL — repoint order: database → backend → frontend → verify webhook delivery.
3. **Incident communication:** declare incident → status page/email to affected workspaces →
   per-workspace data-loss statement using measured RPO → post-recovery report within 48 h.
4. **Rollback:** if a restore is bad, keep the failed target database for forensics, re-point to
   the previous known-good backup, and re-run §5 before re-opening writes.

## 7. Post-recovery checks

- [ ] `npm run migrate` idempotent against restored DB
- [ ] `npm test` green (RLS + runtime-role probes)
- [ ] Webhook HMAC verification works (test delivery)
- [ ] Queue drains: `GET /api/cron/queue-drain` with `CRON_SECRET`
- [ ] `hopper_app` credential rotation re-applied (runbook §2)
- [ ] Metrics endpoint reports healthy (`/api/health`, `/api/metrics`)
- [ ] Record actual RPO/RTO in `docs/project/CURRENT_STATE.md`
