import { Check } from 'lucide-react';
import { Reveal } from './reveal';

const FEATURES = [
  'No paid tiers, checkout, or credit card',
  '300 KB bounded log slicing with secret scrubbing',
  'SHA-256 failure fingerprinting and flakiness signals',
  'Multi-provider AI diagnosis with deterministic fallback',
  'Sticky pull-request comments',
  'Slack and Discord alerts',
];

/**
 * Hopper is free: one card states the product model instead of comparing
 * paid tiers. The section keeps the `pricing` anchor for existing links.
 */
export function PricingSection() {
  return (
    <section id="pricing" className="border-t border-lh-ink/15 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <Reveal className="lg:col-span-5">
            <h2 className="max-w-[18ch] text-[clamp(2rem,4.4vw,2.9rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance break-words text-lh-ink">
              Free for every developer.
            </h2>
            <p className="mt-6 max-w-[42ch] text-lg leading-relaxed text-lh-ink-2">
              Hopper is free to use. There is no checkout, no payment method, and no paid plan.
            </p>
          </Reveal>

          <Reveal delay={80} className="lg:col-span-7">
            <div className="lh-card lh-card-lift flex h-full flex-col overflow-hidden">
              <div className="relative px-6 pt-6">
                <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-lh-lime" />
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-lg font-semibold tracking-[-0.02em] text-lh-ink">
                    Hopper
                  </h3>
                  <span className="bg-lh-lime px-2 py-1 font-mono text-[11px] leading-none text-lh-on-lime">
                    Free
                  </span>
                </div>
              </div>
              <div className="flex flex-1 flex-col px-6 pt-5 pb-6">
                <p className="min-h-10 text-sm leading-relaxed text-lh-ink-2">
                  Everything in the product is available without a payment method.
                </p>
                <p className="mt-6 flex items-baseline gap-2">
                  <span className="text-5xl font-semibold tracking-[-0.04em] text-lh-ink tabular-nums">
                    $0
                  </span>
                  <span className="text-sm text-lh-ink-3">forever</span>
                </p>
                <ul className="mt-6 grid flex-1 gap-3 border-t border-lh-ink/15 pt-6 sm:grid-cols-2">
                  {FEATURES.map((feature) => (
                    <li key={feature} className="flex gap-2.5 text-sm text-lh-ink-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-lh-moss" aria-hidden="true" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <a href="/signup" className="lh-btn lh-btn-primary mt-7 w-full">
                  Start free with GitHub
                </a>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
