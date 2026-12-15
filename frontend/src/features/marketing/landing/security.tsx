import { Reveal } from './reveal';

const GUARDS = [
  {
    tag: 'HMAC-SHA256',
    title: 'Signed webhooks only',
    body: 'Every GitHub delivery is checked with a constant-time HMAC before it reaches the queue, and a delivery ID is claimed once so replays are dropped.',
  },
  {
    tag: 'scrub',
    title: 'Secrets never leave the tenant',
    body: 'GitHub tokens, AWS keys, private key blocks, bearer tokens and database URIs are redacted from the log before it is persisted or sent to a model.',
  },
  {
    tag: 'RLS',
    title: 'Row-level isolation',
    body: 'Postgres row-level security scopes every read to the workspace that owns the row. No tenant query runs without that filter.',
  },
  {
    tag: 'outbox',
    title: 'No broker to trust',
    body: 'The job queue is a Postgres outbox with dead letters in the same database. No Redis, no third-party broker, nothing else to secure.',
  },
];

/**
 * Verified trust, stated as mechanism rather than badge: each claim names the
 * thing in the codebase that enforces it.
 */
export function SecuritySection() {
  return (
    <section id="security" className="border-t border-lh-ink/15 bg-lh-paper-2 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <Reveal>
              <h2 className="max-w-[16ch] text-[clamp(2rem,4.4vw,2.9rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance break-words text-lh-ink">
                Nothing leaves the tenant until it is safe to send.
              </h2>
            </Reveal>
            <Reveal delay={80}>
              <p className="mt-6 max-w-[32ch] text-lg leading-relaxed text-lh-ink-2">
                CI logs are untrusted input. Hopper treats them that way at every hop.
              </p>
            </Reveal>
            <Reveal delay={140}>
              <p className="lh-meta mt-8 max-w-[30ch]">
                The full threat model lives in the repository.
              </p>
            </Reveal>
          </div>

          <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-8">
            {GUARDS.map((guard, i) => (
              <Reveal key={guard.tag} as="li" delay={(i % 2) * 60}>
                <div className="lh-card h-full p-6">
                  <p className="flex items-center gap-2 font-mono text-xs text-lh-moss">
                    <span aria-hidden="true" className="lh-pixel h-1.5 w-1.5" />
                    {guard.tag}
                  </p>
                  <h3 className="mt-3 text-[1.0625rem] leading-snug font-semibold tracking-[-0.015em] text-lh-ink">
                    {guard.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-lh-ink-2">{guard.body}</p>
                </div>
              </Reveal>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
