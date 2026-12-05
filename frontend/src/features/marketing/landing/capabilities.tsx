import { Reveal } from './reveal';

const FEATURES = [
  {
    title: 'Failure fingerprinting',
    body: 'Volatile tokens normalize into canonical SHA-256 signatures, so the same failure is one record, not fifty.',
  },
  {
    title: 'Flakiness scoring',
    body: 'Bayesian heuristics score failures across commit SHAs, retries and branches, surfacing the tests that erode trust in your suite.',
  },
  {
    title: 'Multi-provider AI gateway',
    body: 'Groq primary, NVIDIA NIM secondary, Claude and OpenAI available, with circuit breakers and a deterministic fallback.',
  },
  {
    title: 'pgvector semantic cache',
    body: 'HNSW-indexed embeddings match new failures against past diagnoses, resolving identical root causes sub-second.',
  },
  {
    title: 'Secret scrubbing by default',
    body: 'Credentials are stripped before persistence or any model call. Tenant isolation enforced with Postgres RLS.',
  },
  {
    title: 'Diff-grounded PR comments',
    body: 'Diagnoses cite exact lines and validate against the diff, one continuously updated comment instead of bot noise.',
  },
];

export function CapabilitiesSection() {
  return (
    <section id="capabilities" className="border-t border-hairline py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="max-w-2xl">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            An intelligence layer, not another dashboard.
          </h2>
        </Reveal>

        <div className="mt-16 grid gap-x-16 border-t border-hairline md:grid-cols-2">
          {FEATURES.map((feature, i) => (
            <Reveal key={feature.title} delay={(i % 2) * 80}>
              <div className="group border-b border-hairline py-8 transition-colors duration-fast hover:border-accent/40">
                <h3 className="text-base font-medium transition-colors duration-fast group-hover:text-accent">
                  {feature.title}
                </h3>
                <p className="mt-2.5 max-w-md text-sm leading-relaxed text-ink-secondary">
                  {feature.body}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
