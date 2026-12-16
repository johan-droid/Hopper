import { Check } from 'lucide-react';
import { Reveal } from './reveal';

const TIERS = [
  {
    name: 'Hobby',
    price: '$0',
    cadence: 'forever',
    description: 'For indie developers on GitHub.',
    cta: 'Start free with GitHub',
    highlighted: false,
    badge: null,
    features: [
      '30 runs a month',
      '300 KB log slicer',
      'Deterministic diagnoses',
      'Sticky PR comment',
      '24-hour history',
    ],
  },
  {
    name: 'Pro',
    price: '$9',
    cadence: 'per user / month',
    description: 'For teams done re-running flaky suites.',
    cta: 'Start free with GitHub',
    highlighted: true,
    badge: 'Free — Active',
    features: [
      '250 runs a month',
      'Live AI provider',
      'Flakiness matrix',
      'Semantic cache',
      '30-day history',
    ],
  },
  {
    name: 'Team',
    price: '$29',
    cadence: 'per user / month',
    description: 'For orgs needing isolation and budgets.',
    cta: 'Start free with GitHub',
    highlighted: false,
    badge: 'Inactive (Free now)',
    features: [
      '1,000 runs a month',
      'Multi-org access',
      'Budget and quota guard',
      'Slack and Discord alerts',
      '90-day history',
    ],
  },
];

/**
 * Three equal tiles, because a price is a comparison. The emphasised tier
 * takes a lime crown and a lifted shadow, never a different body colour, and
 * its action sits on the same baseline as its neighbours.
 */
export function PricingSection() {
  return (
    <section id="pricing" className="border-t border-lh-ink/15 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="max-w-[40ch]">
          <h2 className="max-w-[18ch] text-[clamp(2rem,4.4vw,2.9rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance break-words text-lh-ink">
            Pays for itself the first week.
          </h2>
          <p className="mt-6 text-lg leading-relaxed text-lh-ink-2">
            One diagnosed failure saves an hour.
          </p>
        </Reveal>

        <div className="mt-14 grid items-stretch gap-5 lg:grid-cols-3">
          {TIERS.map((tier, i) => (
            <Reveal key={tier.name} delay={i * 60}>
              <div
                className={`lh-card flex h-full flex-col overflow-hidden ${
                  tier.highlighted ? 'lh-card-lift' : ''
                }`}
              >
                <div className="relative px-6 pt-6">
                  {tier.highlighted ? (
                    <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-lh-lime" />
                  ) : null}
                  <div className="flex items-baseline justify-between gap-4">
                    <h3 className="text-lg font-semibold tracking-[-0.02em] text-lh-ink">
                      {tier.name}
                    </h3>
                    {tier.badge ? (
                      <span className="bg-lh-lime px-2 py-1 font-mono text-[11px] leading-none text-lh-on-lime">
                        {tier.badge}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-1 flex-col px-6 pt-5 pb-6">
                  <p className="min-h-10 text-sm leading-relaxed text-lh-ink-2">
                    {tier.description}
                  </p>
                  <p className="mt-6 flex items-baseline gap-2">
                    <span className="text-5xl font-semibold tracking-[-0.04em] text-lh-ink tabular-nums">
                      {tier.price}
                    </span>
                    <span className="text-sm text-lh-ink-3">{tier.cadence}</span>
                  </p>
                  <ul className="mt-6 flex-1 space-y-3 border-t border-lh-ink/15 pt-6">
                    {tier.features.map((feature) => (
                      <li key={feature} className="flex gap-2.5 text-sm text-lh-ink-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-lh-moss" aria-hidden="true" />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <a
                    href="/signup"
                    className={`lh-btn mt-7 w-full ${
                      tier.highlighted ? 'lh-btn-primary' : 'lh-btn-ghost'
                    }`}
                  >
                    {tier.cta}
                  </a>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
