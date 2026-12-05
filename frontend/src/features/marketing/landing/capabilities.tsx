import { Reveal } from './reveal';

const FEATURES = [
  {
    title: 'Failure fingerprinting',
    body: 'Volatile tokens normalize into SHA-256 signatures, one record per failure.',
    span: 'lg:col-span-6 lg:row-span-2',
    lead: true,
  },
  {
    title: 'Flakiness scoring',
    body: 'Failures are scored across commits, retries and branches, so flaky tests surface.',
    span: 'lg:col-span-3',
    lead: false,
  },
  {
    title: 'Multi-provider gateway',
    body: 'Groq first, NVIDIA NIM second, Claude and OpenAI available, with a fallback.',
    span: 'lg:col-span-3',
    lead: false,
  },
  {
    title: 'pgvector semantic cache',
    body: 'HNSW embeddings match new failures against past diagnoses in under a second.',
    span: 'lg:col-span-3',
    lead: false,
  },
  {
    title: 'Secret scrubbing',
    body: 'Credentials are stripped before persistence. Postgres RLS isolates tenants.',
    span: 'lg:col-span-3',
    lead: false,
  },
  {
    title: 'Diff-grounded PR comments',
    body: 'Diagnoses cite exact lines and validate against the diff, in one comment.',
    span: 'lg:col-span-12',
    lead: false,
  },
];

/**
 * The page's second bento: one lead tile at twice the height of its
 * neighbours, four equal tiles beneath it, and a wide tile that closes
 * the set.
 */
export function CapabilitiesSection() {
  return (
    <section id="capabilities" className="border-t border-hairline py-40">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <h2 className="max-w-[22ch] text-[2.5rem] leading-[1.06] font-semibold tracking-tight text-balance break-words sm:text-[3rem]">
            An intelligence layer, not another dashboard.
          </h2>
        </Reveal>

        <div className="mt-14 grid gap-4 lg:grid-cols-12">
          {FEATURES.map((feature, i) => (
            <Reveal key={feature.title} delay={(i % 2) * 60} className={feature.span}>
              <div
                className={`surface flex h-full flex-col rounded-xl p-6 sm:p-7 ${
                  feature.lead ? 'justify-center' : ''
                }`}
              >
                <h3
                  className={
                    feature.lead
                      ? 'max-w-[20ch] text-2xl leading-tight font-medium sm:text-3xl'
                      : 'text-[1rem] leading-snug font-medium'
                  }
                >
                  {feature.title}
                </h3>
                <p
                  className={`mt-3 max-w-[46ch] text-sm leading-relaxed text-ink-secondary ${
                    feature.lead ? 'sm:text-[1rem]' : ''
                  }`}
                >
                  {feature.body}
                </p>
                {feature.lead ? (
                  <p className="mt-8 font-mono text-sm text-ink-secondary">f3a9…c21</p>
                ) : null}
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
