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
    a: 'No. Each failure updates one sticky comment instead of adding another. Retries and repeat failures fold into the same thread, and the comment records when the failure was last seen.',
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
    <section id="faq" className="border-t border-lh-ink/15 bg-lh-paper-2 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <Reveal>
              <h2 className="max-w-[12ch] text-[clamp(2rem,4.4vw,2.9rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance break-words text-lh-ink">
                Questions, answered.
              </h2>
            </Reveal>
            <Reveal delay={80}>
              <p className="mt-5 max-w-[30ch] text-[1rem] leading-relaxed text-lh-ink-2">
                Before you connect a repository.
              </p>
            </Reveal>
          </div>

          <Reveal delay={120} className="lg:col-span-8">
            <div className="border-t border-lh-ink/15">
              {FAQS.map((faq, index) => {
                const open = openIndex === index;
                const buttonId = `${baseId}-faq-${index}`;
                const panelId = `${baseId}-faq-panel-${index}`;
                return (
                  <div key={faq.q} className="border-b border-lh-ink/15">
                    <h3>
                      <button
                        type="button"
                        id={buttonId}
                        aria-expanded={open}
                        aria-controls={panelId}
                        onClick={() => setOpenIndex(open ? null : index)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 py-4 text-left text-[0.9375rem] leading-snug font-semibold tracking-[-0.01em] text-lh-ink transition-colors duration-fast ease-standard hover:text-lh-moss disabled:cursor-not-allowed disabled:opacity-60 sm:gap-6 sm:text-[1.0625rem]"
                      >
                        {faq.q}
                        <Plus
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 text-lh-moss transition-transform duration-panel ease-standard motion-reduce:transition-none sm:h-5 sm:w-5 ${
                            open ? 'rotate-45' : 'rotate-0'
                          }`}
                        />
                      </button>
                    </h3>
                    <MotionCollapsible open={open} id={panelId}>
                      {open ? (
                        <div role="region" aria-labelledby={buttonId}>
                          <p className="max-w-[62ch] pb-5 text-sm leading-relaxed text-lh-ink-2">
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
