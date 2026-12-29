'use client';

import { Lock, ShieldCheck, Layers, GitCommitHorizontal } from 'lucide-react';

const GUARANTEES = [
  {
    icon: ShieldCheck,
    title: 'Signed webhook ingress',
    body: 'HMAC-SHA256 raw-body verification and replay deduplication on every incoming GitHub event.',
  },
  {
    icon: Lock,
    title: 'Pre-LLM secret scrubbing',
    body: 'Credentials, tokens, private keys, and database URIs are redacted before persistence or AI calls.',
  },
  {
    icon: Layers,
    title: 'Workspace-scoped isolation',
    body: 'Repositories, diagnostic history, caches, and embeddings stay scoped to the active workspace.',
  },
  {
    icon: GitCommitHorizontal,
    title: 'Evidence & failover transparency',
    body: 'HttpOnly session cookies, explicit AI vs. heuristic provenance, and bounded provider deadlines.',
  },
] as const;

export function SecurityTrustStrip() {
  return (
    <section
      id="security-architecture"
      className="lp-section-anchor border-t border-[var(--lp-border)] py-20 sm:py-24 lg:py-28"
    >
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="max-w-2xl">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--lp-text-muted)]">
            Security &amp; trust
          </p>
          <h2 className="mt-3 text-balance text-[clamp(1.625rem,1.25rem+1.4vw,2.25rem)] font-semibold tracking-[-0.03em] leading-[1.12] text-[var(--lp-text)]">
            Built to fail closed and show its work
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-8 border-t border-[var(--lp-border)] pt-8 sm:grid-cols-2 lg:grid-cols-4">
          {GUARANTEES.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="space-y-2.5">
                <Icon
                  className="h-4 w-4 text-[var(--lp-text-muted)]"
                  aria-hidden="true"
                />
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--lp-text)]">
                  {item.title}
                </h3>
                <p className="text-[13.5px] leading-[1.6] text-[var(--lp-text-secondary)]">
                  {item.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
