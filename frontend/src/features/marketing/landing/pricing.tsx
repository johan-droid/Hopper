import { Check } from 'lucide-react';
import { Reveal } from './reveal';

const TIERS = [
  {
    name: 'Hobby',
    price: '$0',
    cadence: 'forever',
    description: 'For indie developers and open-source repos on GitHub Actions.',
    cta: 'Start free with GitHub',
    highlighted: false,
    badge: null,
    features: [
      '100 CI failure diagnoses per month',
      'Up to 3 GitHub repositories',
      'Secret scrubber and 300 KB log slicer',
      'Diff-grounded PR fix comments',
      '7-day failure signature history',
    ],
  },
  {
    name: 'Pro',
    price: '$9',
    cadence: 'per user / month',
    description: 'For engineering teams done re-running flaky suites by hand.',
    cta: 'Start 14-day trial',
    highlighted: true,
    badge: 'Most popular',
    features: [
      '2,500 CI failure diagnoses per month',
      'Unlimited GitHub repositories',
      'Cross-run flakiness engine and scoring',
      'pgvector semantic diagnosis cache',
      'Slack and Discord incident alerts',
      '90-day signature analytics and trends',
    ],
  },
  {
    name: 'Team',
    price: '$29',
    cadence: 'per user / month',
    description: 'For scaling orgs that need isolation and budget governance.',
    cta: 'Deploy Team workspace',
    highlighted: false,
    badge: null,
    features: [
      '10,000 CI failure diagnoses per month',
      'Multi-org workspaces and role-based access',
      'Atomic AI budget and quota guard',
      'Priority provider failover mesh',
      'Stripe self-serve billing and invoices',
      'Dedicated audit log and 99.98% SLA',
    ],
  },
];

export function PricingSection() {
  return (
    <section id="pricing" className="border-t border-hairline py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Pays for itself the first week.
          </h2>
          <p className="mx-auto mt-6 max-w-md text-lg leading-relaxed text-ink-secondary">
            One diagnosed failure saves an hour of log archaeology. Plans scale with your
            team.
          </p>
        </Reveal>

        <div className="mt-16 grid gap-6 lg:grid-cols-3">
          {TIERS.map((tier, i) => (
            <Reveal key={tier.name} delay={i * 100}>
              <div
                className={`group relative flex h-full flex-col rounded-xl p-8 transition-[border-color,box-shadow,transform] duration-fast ease-standard motion-safe:hover:-translate-y-0.5 ${
                  tier.highlighted
                    ? 'border border-accent/50 bg-raised shadow-raised hover:border-accent/80'
                    : 'border border-hairline bg-raised hover:border-ink-muted/40'
                }`}
              >
                <div className="flex items-baseline justify-between">
                  <h3 className="font-medium">{tier.name}</h3>
                  {tier.badge && (
                    <span className="text-xs text-accent">{tier.badge}</span>
                  )}
                </div>
                <p className="mt-1.5 min-h-10 text-sm leading-relaxed text-ink-secondary">
                  {tier.description}
                </p>
                <p className="mt-6 flex items-baseline gap-2">
                  <span className="text-5xl font-semibold tracking-tight">{tier.price}</span>
                  <span className="text-sm text-ink-muted">{tier.cadence}</span>
                </p>
                <a
                  href="/signup"
                  className={`mt-8 rounded-md px-4 py-3 text-center text-sm font-medium transition-[opacity,transform] duration-fast ease-standard hover:opacity-90 motion-safe:active:scale-[0.99] ${
                    tier.highlighted
                      ? 'bg-accent text-accent-contrast'
                      : 'border border-hairline text-ink hover:bg-overlay'
                  }`}
                >
                  {tier.cta}
                </a>
                <ul className="mt-8 space-y-3.5 border-t border-hairline pt-8">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex gap-2.5 text-sm text-ink-secondary">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
