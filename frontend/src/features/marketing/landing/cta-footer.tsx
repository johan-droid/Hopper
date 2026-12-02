import { ArrowRight, Bug } from 'lucide-react';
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
    heading: 'Resources',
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

export function CtaFooter() {
  return (
    <>
      <section className="border-t border-hairline py-24">
        <Reveal className="mx-auto max-w-3xl px-4 text-center sm:px-6">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
            Your next red build already knows why it failed.
          </h2>
          <p className="mx-auto mt-6 max-w-md text-lg leading-relaxed text-ink-secondary">
            Install Hopper, push a commit, and read the diagnosis instead of the log.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href="/signup"
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-accent px-6 py-3 text-sm font-medium text-accent-contrast transition-opacity hover:opacity-90 sm:w-auto"
            >
              Start free with GitHub
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="#pricing"
              className="inline-flex w-full items-center justify-center rounded-md border border-hairline px-6 py-3 text-sm font-medium text-ink transition-colors hover:bg-raised sm:w-auto"
            >
              Compare plans
            </a>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-hairline py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid gap-10 md:grid-cols-[1.5fr_repeat(3,1fr)]">
            <div>
              <p className="flex items-center gap-2 font-semibold">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <Bug className="h-4 w-4" size={16} />
                </span>
                Hopper
              </p>
              <p className="mt-3 max-w-xs text-sm text-ink-secondary">
                Automated CI/CD failure diagnosis. Named for Grace Hopper, who found the first
                literal bug.
              </p>
            </div>
            {FOOTER_LINKS.map((group) => (
              <nav key={group.heading} aria-label={group.heading}>
                <h3 className="text-sm font-medium">{group.heading}</h3>
                <ul className="mt-3 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.label}>
                      {link.href.startsWith('/') ? (
                        <a href={link.href}
                          className="text-sm text-ink-secondary transition-colors hover:text-ink"
                        >
                          {link.label}
                        </a>
                      ) : (
                        <a
                          href={link.href}
                          className="text-sm text-ink-secondary transition-colors hover:text-ink"
                        >
                          {link.label}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <p className="mt-12 border-t border-hairline pt-6 text-xs text-ink-muted">
            © {new Date().getFullYear()} Hopper. All rights reserved.
          </p>
        </div>
      </footer>
    </>
  );
}
