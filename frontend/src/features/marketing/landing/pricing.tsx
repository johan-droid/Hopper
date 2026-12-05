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
      '100 diagnoses a month',
      '3 repositories',
      '300 KB log slicer',
      'Diff-grounded comments',
      '7-day history',
    ],
  },
  {
    name: 'Pro',
    price: '$9',
    cadence: 'per user / month',
    description: 'For teams done re-running flaky suites.',
    cta: 'Start 14-day trial',
    highlighted: true,
    badge: 'Most popular',
    features: [
      '2,500 diagnoses a month',
      'Unlimited repositories',
      'Flakiness scoring',
      'Semantic cache',
      'Slack and Discord alerts',
      '90-day analytics',
    ],
  },
  {
    name: 'Team',
    price: '$29',
    cadence: 'per user / month',
    description: 'For orgs needing isolation and budgets.',
    cta: 'Deploy Team workspace',
    highlighted: false,
    badge: null,
    features: [
      '10,000 diagnoses a month',
      'Multi-org access',
      'Budget and quota guard',
      'Priority failover',
      'Stripe billing',
      'Audit log and 99.98% SLA',
    ],
  },
];

/**
 * Three equal tiles, because a price is a comparison. The emphasised tier
 * takes a border, a glow and one word, never a different fill, and its
 * action sits on the same baseline as its neighbours.
 */
export function PricingSection() {
  return (
    <section id="pricing" className="border-t border-hairline py-40">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="max-w-[40ch]">
          <h2 className="max-w-[22ch] text-[2.5rem] leading-[1.06] font-semibold tracking-tight text-balance break-words sm:text-[3rem]">
            Pays for itself the first week.
          </h2>
          <p className="mt-6 text-lg leading-relaxed text-ink-secondary">
            One diagnosed failure saves an hour.
          </p>
        </Reveal>

        <div className="mt-14 grid items-stretch gap-4 lg:grid-cols-3">
          {TIERS.map((tier, i) => (
            <Reveal key={tier.name} delay={i * 60}>
              <div
                className={`flex h-full flex-col rounded-xl p-7 ${
                  tier.highlighted
                    ? 'border border-accent/50 bg-raised shadow-glow lg:-mt-3 lg:pb-9'
                    : 'surface'
                }`}
              >
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-lg font-medium">{tier.name}</h3>
                  {tier.badge ? (
                    <span className="text-xs text-accent">{tier.badge}</span>
                  ) : null}
                </div>
                <p className="mt-2 min-h-10 text-sm leading-relaxed text-ink-secondary">
                  {tier.description}
                </p>
                <p className="mt-7 flex items-baseline gap-2">
                  <span className="text-5xl font-semibold tracking-display text-ink tabular-nums">
                    {tier.price}
                  </span>
                  <span className="text-sm text-ink-secondary">{tier.cadence}</span>
                </p>
                <ul className="mt-7 flex-1 space-y-3 border-t border-hairline pt-7">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex gap-2.5 text-sm text-ink-secondary">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <a
                  href="/signup"
                  className={`mt-8 inline-flex h-11 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors duration-fast ease-standard ${
                    tier.highlighted
                      ? 'bg-accent text-accent-contrast hover:bg-accent-bright'
                      : 'border border-hairline text-ink hover:bg-overlay'
                  }`}
                >
                  {tier.cta}
                </a>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
