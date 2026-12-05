import { Reveal } from './reveal';

const INTEGRATIONS = [
  'GitHub Actions',
  'Slack',
  'Discord',
  'Groq',
  'NVIDIA NIM',
  'Anthropic Claude',
  'OpenAI',
  'Stripe',
  'Cloudflare Queues',
  'Supabase',
];

export function IntegrationsSection() {
  return (
    <section id="integrations" className="border-t border-hairline py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <h2 className="max-w-xl text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
            Plugs into the stack you already run.
          </h2>
        </Reveal>
        <Reveal delay={120}>
          <ul className="mt-12 flex flex-wrap gap-x-3 gap-y-3 font-mono text-sm text-ink-secondary">
            {INTEGRATIONS.map((name, i) => (
              <li
                key={name}
                className="flex items-center gap-3 transition-[color,transform] duration-fast ease-standard hover:text-ink motion-safe:hover:-translate-y-0.5"
              >
                {i > 0 && (
                  <span aria-hidden="true" className="text-ink-muted/50">
                    /
                  </span>
                )}
                {name}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
