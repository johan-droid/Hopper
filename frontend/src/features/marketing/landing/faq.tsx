'use client';

import { useId, useState } from 'react';
import { Plus } from 'lucide-react';
import { MotionCollapsible } from '../../../components/ui/motion';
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
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const baseId = useId();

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
            {FAQS.map((faq, index) => {
              const open = openIndex === index;
              const buttonId = `${baseId}-faq-${index}`;
              const panelId = `${baseId}-faq-panel-${index}`;
              return (
                <div key={faq.q} className="py-1">
                  <h3>
                    <button
                      type="button"
                      id={buttonId}
                      aria-expanded={open}
                      aria-controls={panelId}
                      onClick={() => setOpenIndex(open ? null : index)}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 py-4 text-left font-medium transition-colors duration-fast hover:text-ink"
                    >
                      {faq.q}
                      <Plus
                        aria-hidden="true"
                        className={`h-5 w-5 shrink-0 text-ink-muted transition-transform duration-panel ease-standard ${
                          open ? 'rotate-45' : 'rotate-0'
                        }`}
                      />
                    </button>
                  </h3>
                  <MotionCollapsible open={open} id={panelId}>
                    <div role="region" aria-labelledby={buttonId}>
                      <p className="pb-4 text-sm leading-relaxed text-ink-secondary">{faq.a}</p>
                    </div>
                  </MotionCollapsible>
                </div>
              );
            })}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
