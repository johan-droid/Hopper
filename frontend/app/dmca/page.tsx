import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { ROUTES } from '../../src/lib/routes';

export const metadata: Metadata = {
  title: 'DMCA & Copyright Policy · Hopper',
  description:
    'Digital Millennium Copyright Act (DMCA) takedown notice instructions and designated copyright agent details for Hopper.',
};

export default function DmcaPage() {
  const agentName = process.env.NEXT_PUBLIC_DMCA_AGENT_NAME?.trim() || '';
  const agentEmail = process.env.NEXT_PUBLIC_DMCA_AGENT_EMAIL?.trim() || '';
  const agentAddress = process.env.NEXT_PUBLIC_DMCA_AGENT_ADDRESS?.trim() || '';
  const agentPhone = process.env.NEXT_PUBLIC_DMCA_AGENT_PHONE?.trim() || '';
  const hasRegisteredAgent = Boolean(agentName && agentEmail && agentAddress);

  return (
    <div className="lp-root min-h-screen w-full bg-[var(--lp-bg)] text-[var(--lp-text)] antialiased">
      <div className="mx-auto w-full max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <Link
          href={ROUTES.landing}
          className="hp-press inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--lp-text-secondary)] hover:bg-[var(--lp-elevated)] hover:text-[var(--lp-text)]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Back to Hopper</span>
        </Link>

        <header className="mt-8 border-b border-[var(--lp-border)] pb-6">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]">
            Legal · 17 U.S.C. § 512
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-[var(--lp-text)]">
            DMCA &amp; Copyright Policy
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--lp-text-secondary)]">
            Hopper respects intellectual property rights and responds to valid copyright takedown
            notices under the Digital Millennium Copyright Act (DMCA).
          </p>
        </header>

        <main className="mt-8 space-y-8 text-sm leading-relaxed text-[var(--lp-text-secondary)]">
          <section className="rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6">
            <h2 className="text-base font-semibold text-[var(--lp-text)]">
              Designated Copyright Agent
            </h2>
            {hasRegisteredAgent ? (
              <dl className="mt-4 space-y-2 text-sm">
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                    Agent Name
                  </dt>
                  <dd className="mt-0.5 text-[var(--lp-text)]">{agentName}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                    Mailing Address
                  </dt>
                  <dd className="mt-0.5 text-[var(--lp-text)]">{agentAddress}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                    Email
                  </dt>
                  <dd className="mt-0.5">
                    <a
                      href={`mailto:${agentEmail}`}
                      className="text-[var(--lp-accent-text)] underline underline-offset-4"
                    >
                      {agentEmail}
                    </a>
                  </dd>
                </div>
                {agentPhone ? (
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                      Phone
                    </dt>
                    <dd className="mt-0.5 text-[var(--lp-text)]">{agentPhone}</dd>
                  </div>
                ) : null}
              </dl>
            ) : (
              <div className="mt-3 rounded-xl border border-[var(--lp-warn-border)] bg-[var(--lp-warn-soft)] p-4 text-xs leading-relaxed text-[var(--lp-warn-text)]">
                <p className="font-semibold">Designated Agent registration pending</p>
                <p className="mt-1">
                  This deployment has not configured a U.S. Copyright Office registered agent yet.
                  Before accepting public user content in production, register an agent at{' '}
                  <a
                    href="https://dmca.copyright.gov"
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2"
                  >
                    dmca.copyright.gov
                  </a>{' '}
                  and set <code className="font-mono">NEXT_PUBLIC_DMCA_AGENT_NAME</code>,{' '}
                  <code className="font-mono">NEXT_PUBLIC_DMCA_AGENT_EMAIL</code>, and{' '}
                  <code className="font-mono">NEXT_PUBLIC_DMCA_AGENT_ADDRESS</code>.
                </p>
              </div>
            )}
          </section>

          <section>
            <h2 className="text-base font-semibold text-[var(--lp-text)]">
              Filing a DMCA Takedown Notice
            </h2>
            <p className="mt-2">
              To submit a notice of claimed infringement under 17 U.S.C. § 512(c)(3), send a written
              communication containing:
            </p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5">
              <li>A physical or electronic signature of the copyright owner or authorized agent.</li>
              <li>Identification of the copyrighted work claimed to have been infringed.</li>
              <li>
                Identification of the material to be removed (e.g. URL, workspace ID, or attachment
                reference) with enough detail for us to locate it.
              </li>
              <li>Your contact information (address, telephone number, and email address).</li>
              <li>
                A statement of good-faith belief that the disputed use is not authorized by the
                copyright owner, its agent, or the law.
              </li>
              <li>
                A statement under penalty of perjury that the information is accurate and that you
                are authorized to act on behalf of the copyright owner.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-base font-semibold text-[var(--lp-text)]">
              Counter-Notice &amp; Repeat Infringers
            </h2>
            <p className="mt-2">
              If material you submitted (such as feedback attachments or content in a public
              workspace) was removed by mistake or misidentification, you may submit a
              counter-notice meeting the requirements of 17 U.S.C. § 512(g)(3). Hopper reserves the
              right to suspend or terminate accounts of repeat infringers in appropriate
              circumstances.
            </p>
          </section>
        </main>
      </div>
    </div>
  );
}
