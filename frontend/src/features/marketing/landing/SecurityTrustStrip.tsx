'use client';


/* SecurityTrustStrip — single horizontal bar showing real hardened
   backend guarantees from Waves 1–4. No fake compliance badges (e.g. SOC2). */

export function SecurityTrustStrip() {
  return (
    <section
      id="security-architecture"
      className="rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-8"
    >
      <div className="max-w-2xl">
        <p
          className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
        >
          HARDENED ARCHITECTURE
        </p>
        <h2
          className="mt-2 text-2xl sm:text-3xl lg:text-[2.25rem] font-semibold tracking-[-0.03em] leading-[1.14] text-[var(--lp-text)]"
        >
          Engineered to fail closed
        </h2>
      </div>

      <div
        className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-6 border-t border-[var(--lp-border)]"
      >
        {/* 1. HMAC-SHA256 Webhooks */}
        <div>
          <p
            className="text-[10px] font-mono uppercase tracking-[0.1em] text-[var(--lp-text-muted)] mb-1"
          >
            HMAC-SHA256 Webhooks
          </p>
          <p
            className="text-[var(--lp-text)] leading-relaxed"
          >
            Raw-body signature verification and atomic delivery deduplication. Every
            webhook payload is cryptographically signed and verified before ingress,
            preventing replay or tampering attacks.
          </p>
        </div>

        {/* 2. Strict Tenant Isolation */}
        <div>
          <p
            className="text-[10px] font-mono uppercase tracking-[0.1em] text-[var(--lp-text-muted)] mb-1"
          >
            Strict Tenant Isolation
          </p>
          <p
            className="text-[var(--lp-text)] leading-relaxed"
          >
            Workspace-scoped caches, embeddings, repositories, and diagnostic history.
            No cross-tenant data leakage is possible — RLS policies enforce isolation
            at the PostgreSQL level for every public table.
          </p>
        </div>

        {/* 3. Fail-Closed Sessions */}
        <div>
          <p
            className="text-[10px] font-mono uppercase tracking-[0.1em] text-[var(--lp-text-muted)] mb-1"
          >
            Fail-Closed Sessions
          </p>
          <p
            className="text-[var(--lp-text)] leading-relaxed"
          >
            Cookie-bound OAuth state, HttpOnly cookies, and durable session revocation.
            If a session is revoked, all in-flight diagnoses immediately report
            \`authenticated === false\` and protected routes return \`401\`.
          </p>
        </div>

        {/* 4. Bounded AI Failover */}
        <div>
          <p
            className="text-[10px] font-mono uppercase tracking-[0.1em] text-[var(--lp-text-muted)] mb-1"
          >
            Bounded AI Failover
          </p>
          <p
            className="text-[var(--lp-text)] leading-relaxed"
          >
            Hard 60-second overall provider deadline with transparent heuristic fallback.
            If the live AI provider exceeds the deadline, Hopper surfaces a clear
            “Heuristic Fallback” badge with the explicit reason — never fakes an AI
            answer.
          </p>
        </div>
      </div>
    </section>
  );
}