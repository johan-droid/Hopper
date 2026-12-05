import { Reveal } from './reveal';

const INTEGRATIONS = [
  'GitHub Actions',
  'Supabase',
  'Groq',
  'NVIDIA NIM',
  'Anthropic Claude',
  'OpenAI',
  'Stripe',
  'Slack',
  'Discord',
  'PostgreSQL Outbox',
];

/** A two-column index of the stack, parted by hairlines rather than chips. */
export function IntegrationsSection() {
  return (
    <section id="integrations" className="border-t border-hairline py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Reveal>
              <h2 className="max-w-[16ch] text-[2.5rem] leading-[1.06] font-semibold tracking-tight text-balance break-words sm:text-[3rem]">
                Plugs into the stack you already run.
              </h2>
            </Reveal>
          </div>

          <ul className="grid gap-x-12 border-t border-hairline sm:grid-cols-2 lg:col-span-8">
            {INTEGRATIONS.map((name, i) => (
              <Reveal
                key={name}
                as="li"
                delay={(i % 2) * 40}
                className="border-b border-hairline"
              >
                <span className="block py-4 text-[1rem] text-ink-secondary">{name}</span>
              </Reveal>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
