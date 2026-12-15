import { Reveal } from './reveal';

const INTEGRATIONS = [
  { name: 'GitHub Actions', role: 'trigger' },
  { name: 'Supabase', role: 'database' },
  { name: 'Groq', role: 'model' },
  { name: 'NVIDIA NIM', role: 'model' },
  { name: 'Anthropic Claude', role: 'model' },
  { name: 'OpenAI', role: 'model' },
  { name: 'Stripe', role: 'billing' },
  { name: 'Slack', role: 'alerts' },
  { name: 'Discord', role: 'alerts' },
  { name: 'PostgreSQL outbox', role: 'queue' },
];

/** The stack as an index: name on the left, its job on the right. */
export function IntegrationsSection() {
  return (
    <section id="integrations" className="border-t border-lh-ink/15 py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <Reveal>
              <h2 className="max-w-[15ch] text-[clamp(1.8rem,3.6vw,2.4rem)] leading-[1.06] font-semibold tracking-[-0.03em] text-balance break-words text-lh-ink">
                Plugs into the stack you already run.
              </h2>
            </Reveal>
            <Reveal delay={80}>
              <p className="lh-meta mt-5 max-w-[24ch]">
                GitHub Actions in, one pull request comment out.
              </p>
            </Reveal>
          </div>

          <ul className="grid gap-x-12 border-t border-lh-ink/15 sm:grid-cols-2 lg:col-span-8">
            {INTEGRATIONS.map((item, i) => (
              <Reveal
                key={item.name}
                as="li"
                delay={(i % 2) * 40}
                className="border-b border-lh-ink/15"
              >
                <span className="flex items-baseline justify-between gap-4 py-3.5">
                  <span className="text-[1rem] text-lh-ink">{item.name}</span>
                  <span className="font-mono text-xs text-lh-ink-3">{item.role}</span>
                </span>
              </Reveal>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
