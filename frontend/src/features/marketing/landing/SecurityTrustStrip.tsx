'use client';

const GUARANTEES = [
  {
    title: 'HMAC-SHA256 Webhooks',
    body: 'Raw-body signature verification and atomic delivery deduplication.',
  },
  {
    title: 'Strict Tenant Isolation',
    body: 'Workspace-scoped caches, embeddings, repositories, and diagnostic history.',
  },
  {
    title: 'Fail-Closed Sessions',
    body: 'Cookie-bound OAuth state, HttpOnly cookies, and durable session revocation.',
  },
  {
    title: 'Bounded AI Failover',
    body: 'Hard 60-second overall provider deadline with transparent heuristic fallback.',
  },
] as const;

export function SecurityTrustStrip() {
  return (
    <section
      id="security-architecture"
      className="lp-section-anchor border-t border-[var(--lp-border)] py-20 sm:py-28 lg:py-32"
    >
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-8 shadow-[inset_0_1px_0_0_var(--lp-sheen)]">
          <div className="max-w-2xl">
            <p className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]">
              HARDENED ARCHITECTURE
            </p>
            <h2 className="mt-3 text-2xl sm:text-3xl lg:text-[2.25rem] font-semibold tracking-[-0.03em] leading-[1.14] text-[var(--lp-text)]">
              Engineered to fail closed
            </h2>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-6 border-t border-[var(--lp-border)]">
            {GUARANTEES.map((item) => (
              <div key={item.title}>
                <h3 className="text-sm font-semibold tracking-[-0.01em] text-[var(--lp-text)]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
