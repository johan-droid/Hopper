import { Bug } from 'lucide-react';
import { Reveal } from './reveal';

const FOOTER_LINKS = [
  {
    heading: 'Product',
    links: [
      { label: 'How it works', href: '#how-it-works' },
      { label: 'Capabilities', href: '#capabilities' },
      { label: 'Integrations', href: '#integrations' },
      { label: 'Pricing', href: '#pricing' },
    ],
  },
  {
    heading: 'Start',
    links: [
      { label: 'Sign in', href: '/login' },
      { label: 'Create account', href: '/signup' },
      { label: 'GitHub', href: 'https://github.com' },
    ],
  },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy', href: '#' },
      { label: 'Terms', href: '#' },
      { label: 'Security', href: '#' },
    ],
  },
];

/**
 * The close is a band: a change of paper edge to edge, the last action on
 * its calm side, then a mast footer where the wordmark is the largest type
 * on the page's last screen.
 */
export function CtaFooter() {
  return (
    <>
      <section className="border-t border-hairline bg-base py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal className="max-w-[46rem]">
            <h2 className="max-w-[22ch] text-[2.5rem] leading-[1.04] font-semibold tracking-tight text-balance break-words sm:text-[3.5rem]">
              Your next red build already knows why it failed.
            </h2>
            <p className="mt-6 max-w-[44ch] text-lg leading-relaxed text-ink-secondary">
              Install Hopper, push a commit, and read the diagnosis instead of the log.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <a
                href="/signup"
                className="inline-flex h-12 w-full items-center justify-center rounded-md bg-accent px-6 text-sm font-medium text-accent-contrast transition-colors duration-fast ease-standard hover:bg-accent-bright motion-safe:active:scale-[0.99] sm:w-auto"
              >
                Start free with GitHub
              </a>
              <a
                href="#pricing"
                className="inline-flex h-12 w-full items-center justify-center rounded-md border border-hairline px-6 text-sm font-medium text-ink transition-colors duration-fast ease-standard hover:bg-raised sm:w-auto"
              >
                Compare plans
              </a>
            </div>
          </Reveal>
        </div>
      </section>

      <footer className="border-t border-hairline">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <p className="flex items-center gap-3 text-[clamp(2.5rem,7vw,4.5rem)] leading-none font-semibold tracking-display text-ink">
            <span className="flex h-[0.55em] w-[0.55em] shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
              <Bug size={22} aria-hidden="true" />
            </span>
            Hopper
          </p>
          <p className="mt-6 max-w-[46ch] text-[1rem] leading-relaxed text-ink-secondary">
            Automated CI/CD failure diagnosis. Named for Grace Hopper, who found the first
            literal bug.
          </p>

          <div className="mt-14 grid gap-10 border-t border-hairline pt-10 sm:grid-cols-3">
            {FOOTER_LINKS.map((group) => (
              <nav key={group.heading} aria-label={group.heading}>
                <h3 className="text-sm font-medium text-ink">{group.heading}</h3>
                <ul className="mt-3 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        className="text-sm whitespace-nowrap text-ink-secondary transition-colors duration-fast hover:text-ink"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>

          <p className="mt-12 text-sm text-ink-muted">
            © {new Date().getFullYear()} Hopper. Open source under Apache-2.0.
          </p>
        </div>
      </footer>
    </>
  );
}
