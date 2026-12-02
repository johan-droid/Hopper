import { Reveal } from './reveal';

const FAQS = [
  {
    q: 'How does Hopper get access to my CI logs?',
    a: 'You install the Hopper GitHub App and select repositories. We receive cryptographically verified webhooks for failed workflow runs and pull the log archive through the GitHub API — no agent to run, no CI configuration to change.',
  },
  {
    q: 'What happens to secrets in my logs?',
    a: 'Every log passes through a scrubber that strips AWS keys, GitHub tokens, database URIs and similar credentials before persistence or any AI provider call. Scrubbing happens inside your workspace boundary, before anything leaves it.',
  },
  {
    q: 'Which AI models do you use?',
    a: 'A multi-provider gateway routes diagnoses across Groq (primary), NVIDIA NIM (secondary), Anthropic Claude and OpenAI, with circuit breakers and a deterministic local fallback. Team plans add priority failover and atomic budget quotas.',
  },
  {
    q: 'Will it spam our pull requests?',
    a: 'No. Hopper maintains a single sticky comment per pull request that updates in place as runs retry or new evidence arrives. You get one canonical diagnosis, not a comment thread.',
  },
  {
    q: 'How do you handle flaky tests?',
    a: 'Failures are fingerprinted into canonical SHA-256 signatures and scored across commit SHAs, retries and branches. When the same signature recurs across unrelated commits, Hopper flags it as flaky instead of blaming your diff.',
  },
  {
    q: 'Can I self-host?',
    a: 'The pipeline runs on Postgres 16 with pgvector and a Node.js worker — no Redis, no external broker. Enterprise and Team deployments can run the full stack in your own infrastructure.',
  },
];

export function FaqSection() {
  return (
    <section id="faq" className="border-t border-hairline py-24">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <Reveal className="text-center">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Questions, answered.
          </h2>
        </Reveal>

        <Reveal delay={100}>
          <div className="mt-12 divide-y divide-hairline">
            {FAQS.map((faq) => (
              <details key={faq.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                  {faq.q}
                  <span
                    className="text-xl leading-none text-ink-muted transition-transform duration-200 group-open:rotate-45"
                    aria-hidden="true"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-ink-secondary">{faq.a}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
