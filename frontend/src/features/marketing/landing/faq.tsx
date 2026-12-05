'use client';

import { useId, useState } from 'react';
import { Plus } from 'lucide-react';
import { MotionCollapsible } from '../../../components/ui/motion';
import { Reveal } from './reveal';

const FAQS = [
  {
    q: 'How does Hopper reach my logs?',
    a: 'You install the Hopper GitHub App and select repositories. We receive cryptographically verified webhooks for failed workflow runs and pull the log archive through the GitHub API. No agent to run, no CI configuration to change.',
  },
  {
    q: 'What happens to secrets in my logs?',
    a: 'Every log passes through a scrubber that strips AWS keys, GitHub tokens, database URIs and similar credentials before persistence or any AI provider call. Scrubbing happens inside your workspace boundary, before anything leaves it.',
  },
  {
    q: 'Which AI models?',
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
    a: 'The pipeline runs on Postgres 16 with pgvector and a Node.js worker, with no Redis and no external broker. Enterprise and Team deployments can run the full stack in your own infrastructure.',
  },
];

/**
 * The last split before the close: head on the left, the accordion rows on
 * the right, one hairline between them.
 */
export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const baseId = useId();

  return (
    <section id="faq" className="border-t border-hairline py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Reveal>
              <h2 className="max-w-[14ch] text-[2.5rem] leading-[1.06] font-semibold tracking-tight text-balance break-words sm:text-[3rem]">
                Questions, answered.
              </h2>
            </Reveal>
            <Reveal delay={80}>
              <p className="mt-5 max-w-[30ch] text-[1rem] leading-relaxed text-ink-secondary">
                Before you connect a repository.
              </p>
            </Reveal>
          </div>

          <Reveal delay={120} className="lg:col-span-8">
            <div className="border-t border-hairline">
              {FAQS.map((faq, index) => {
                const open = openIndex === index;
                const buttonId = `${baseId}-faq-${index}`;
                const panelId = `${baseId}-faq-panel-${index}`;
                return (
                  <div key={faq.q} className="border-b border-hairline">
                    <h3>
                      <button
                        type="button"
                        id={buttonId}
                        aria-expanded={open}
                        aria-controls={panelId}
                        onClick={() => setOpenIndex(open ? null : index)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 py-3.5 text-left text-[13px] leading-snug font-medium transition-colors duration-fast ease-standard hover:text-accent disabled:cursor-not-allowed disabled:opacity-60 sm:gap-6 sm:text-[1rem]"
                      >
                        {faq.q}
                        <Plus
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 text-ink-muted transition-transform duration-panel ease-standard sm:h-5 sm:w-5 ${
                            open ? 'rotate-45' : 'rotate-0'
                          }`}
                        />
                      </button>
                    </h3>
                    <MotionCollapsible open={open} id={panelId}>
                      {open ? (
                        <div role="region" aria-labelledby={buttonId}>
                          <p className="max-w-[62ch] pb-5 text-sm leading-relaxed text-ink-secondary">
                            {faq.a}
                          </p>
                        </div>
                      ) : null}
                    </MotionCollapsible>
                  </div>
                );
              })}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
