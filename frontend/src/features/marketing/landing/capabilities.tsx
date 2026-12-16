import { Reveal } from './reveal';
import { HopperMark } from '../brand';

const FEATURES = [
  {
    title: 'Failure fingerprinting',
    body: 'Volatile tokens normalize into SHA-256 signatures, so one bug is one record, not forty.',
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
    body: 'Groq first, NVIDIA NIM second, Claude and OpenAI available, with a circuit-broken fallback.',
    span: 'lg:col-span-3',
    lead: false,
  },
  {
    title: 'pgvector semantic cache',
    body: 'HNSW embeddings match a new failure against diagnoses already made.',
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
    body: 'Diagnoses cite exact lines, validate against the diff, and post as one comment.',
    span: 'lg:col-span-12',
    lead: false,
  },
];

/**
 * The dark band: the page's second bento, where one lead tile sits at twice
 * the height of its neighbours and a wide tile closes the set.
 */
export function CapabilitiesSection() {
  return (
    <section
      id="capabilities"
      className="relative overflow-hidden border-t border-lh-ink/15 bg-lh-fern py-24 text-lh-on-panel sm:py-32"
    >
      <div aria-hidden="true" className="lh-grid-dark pointer-events-none absolute inset-0" />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid items-end gap-6 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-7">
            <h2 className="max-w-[20ch] text-[clamp(2rem,4.4vw,2.9rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance break-words text-lh-on-panel">
              An intelligence layer, not another dashboard.
            </h2>
          </Reveal>
          <Reveal className="lg:col-span-5" delay={80}>
            <p className="max-w-[38ch] text-lg leading-relaxed text-lh-on-panel-2">
              Hopper does the part of CI nobody wants to do: read the failure and say what broke.
            </p>
          </Reveal>
        </div>

        <div className="mt-12 grid gap-4 lg:grid-cols-12">
          {FEATURES.map((feature, i) => (
            <Reveal key={feature.title} delay={(i % 2) * 60} className={feature.span}>
              <div
                className={`lh-card-dark relative flex h-full flex-col overflow-hidden p-6 sm:p-7 ${
                  feature.lead ? 'justify-between' : ''
                }`}
              >
                {feature.lead ? (
                  <HopperMark
                    variant="dark"
                    aria-hidden="true"
                    className="pointer-events-none absolute right-4 bottom-8 w-44 opacity-25 lg:w-52"
                  />
                ) : null}
                <div>
                  <div className="flex items-baseline justify-between gap-4">
                    <h3
                      className={
                        feature.lead
                          ? 'max-w-[18ch] text-2xl leading-tight font-semibold tracking-[-0.025em] sm:text-[1.9rem]'
                          : 'text-[1.0625rem] leading-snug font-semibold tracking-[-0.015em]'
                      }
                    >
                      {feature.title}
                    </h3>
                    <span aria-hidden="true" className="lh-meta-dark shrink-0">
                      0{i + 1}
                    </span>
                  </div>
                  <p
                    className={`mt-2.5 max-w-[44ch] text-sm leading-relaxed text-lh-on-panel-2 ${
                      feature.lead ? 'sm:text-[1rem]' : ''
                    }`}
                  >
                    {feature.body}
                  </p>
                </div>
                {feature.lead ? (
                  <p className="lh-hairline-dark mt-8 border-t pt-4 font-mono text-sm text-lh-lime">
                    f3a9…c21
                  </p>
                ) : null}
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
