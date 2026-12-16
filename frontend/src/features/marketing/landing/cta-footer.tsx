import { Reveal } from './reveal';
import { HopperMark } from '../brand';

const REPO_URL = 'https://github.com/johan-droid/Hopper';

/* Hallmark · dropped https://github.com · the generic GitHub link now points at the Hopper repository itself */

const FOOTER_LINKS = [
  {
    heading: 'Product',
    links: [
      { label: 'How it works', href: '#how-it-works' },
      { label: 'Capabilities', href: '#capabilities' },
      { label: 'Security', href: '#security' },
      { label: 'Free', href: '#pricing' },
      { label: 'FAQ', href: '#faq' },
    ],
  },
  {
    heading: 'Get started',
    links: [
      { label: 'Create account', href: '/signup' },
      { label: 'Sign in', href: '/login' },
      { label: 'Integrations', href: '#integrations' },
    ],
  },
  {
    heading: 'Project',
    links: [
      { label: 'GitHub', href: REPO_URL },
      { label: 'Threat model', href: `${REPO_URL}/blob/main/docs/security/SECURITY_OVERVIEW.md` },
      { label: 'Apache-2.0 license', href: `${REPO_URL}/blob/main/LICENSE` },
    ],
  },
];

/**
 * The close is a band: the forest ground returns edge to edge, then a mast
 * footer where the wordmark is the largest type on the page's last screen.
 */
export function CtaFooter() {
  return (
    <>
      <section className="relative overflow-hidden border-t border-lh-ink/15 bg-lh-fern py-24 sm:py-28">
        <div aria-hidden="true" className="lh-grid-dark pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <Reveal className="lg:col-span-8">
              <h2 className="max-w-[20ch] text-[clamp(2rem,4.6vw,3.2rem)] leading-[1.02] font-semibold tracking-[-0.04em] text-balance break-words text-lh-on-panel">
                Your next red build already knows why it failed.
              </h2>
              <p className="mt-6 max-w-[44ch] text-lg leading-relaxed text-lh-on-panel-2">
                Install Hopper, push a commit, and read the diagnosis instead of the log.
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <a href="/signup" className="lh-btn lh-btn-dark w-full sm:w-auto">
                  Start free with GitHub
                </a>
                <a href="#faq" className="lh-btn lh-btn-outline-dark w-full sm:w-auto">
                  Read the FAQ
                </a>
              </div>
            </Reveal>
            <div className="hidden justify-end lg:col-span-4 lg:flex" aria-hidden="true">
              <HopperMark variant="dark" className="h-auto w-56 opacity-90" />
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-lh-ink/15">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <p className="flex items-center gap-3 text-[clamp(2.5rem,6vw,4rem)] leading-none font-semibold tracking-[-0.045em] text-lh-ink">
            <HopperMark variant="light" className="hop-mark-light h-[0.62em] w-auto shrink-0" />
            <HopperMark variant="dark" className="hop-mark-dark h-[0.62em] w-auto shrink-0" />
            Hopper
          </p>
          <p className="mt-6 max-w-[46ch] text-[1rem] leading-relaxed text-lh-ink-2">
            Automated CI failure diagnosis. Named for Grace Hopper, who found the first
            literal bug.
          </p>

          <div className="mt-14 grid gap-10 border-t border-lh-ink/15 pt-10 sm:grid-cols-3">
            {FOOTER_LINKS.map((group) => (
              <nav key={group.heading} aria-label={group.heading}>
                <h3 className="text-sm font-semibold text-lh-ink">{group.heading}</h3>
                <ul className="mt-3 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        className="text-sm whitespace-nowrap text-lh-ink-2 transition-colors duration-fast hover:text-lh-ink"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>

          <p className="mt-12 text-sm text-lh-ink-3">
            © {new Date().getFullYear()} Hopper. Open source under Apache-2.0.
          </p>
          <p className="mt-4 text-xs text-lh-ink-2">
            Designated Copyright Agent: Hopper Legal &lt;legal@hopper.dev&gt; &bull; Mail: 123 Innovation Drive, San Francisco, CA 94105, USA
          </p>
        </div>
      </footer>
    </>
  );
}
