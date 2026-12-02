'use client';

import { useEffect, useState } from 'react';
import { Bug, Github, Menu, X } from 'lucide-react';

const NAV_LINKS = [
  { label: 'Product', href: '#how-it-works' },
  { label: 'Capabilities', href: '#capabilities' },
  { label: 'Integrations', href: '#integrations' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-colors duration-300 ${
        scrolled || menuOpen
          ? 'border-b border-hairline bg-canvas/85 backdrop-blur-xl'
          : 'border-b border-transparent'
      }`}
    >
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <a href="#top" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Bug size={18} />
          </span>
          Hopper
        </a>

        <div className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm text-ink-secondary transition-colors hover:text-ink"
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="hidden items-center gap-3 md:flex">
          <a
            href="https://github.com"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm text-ink-secondary transition-colors hover:text-ink"
            aria-label="Hopper on GitHub"
          >
            <Github className="h-4 w-4" />
            <span className="rounded-md border border-hairline px-1.5 py-0.5 text-xs">Star</span>
          </a>
          <a href="/login"
            className="rounded-md px-3 py-2 text-sm text-ink-secondary transition-colors hover:text-ink"
          >
            Sign in
          </a>
          <a href="/signup"
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-contrast transition-opacity hover:opacity-90"
          >
            Start free
          </a>
        </div>

        <button
          type="button"
          className="rounded-md p-2 text-ink-secondary hover:text-ink md:hidden"
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </nav>

      {menuOpen && (
        <div id="mobile-menu" className="border-t border-hairline bg-canvas/95 px-4 pb-4 pt-2 md:hidden">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMenuOpen(false)}
              className="block rounded-md px-2 py-3 text-sm text-ink-secondary hover:bg-raised hover:text-ink"
            >
              {link.label}
            </a>
          ))}
          <a href="/signup"
            className="mt-2 block rounded-md bg-accent px-4 py-2.5 text-center text-sm font-medium text-accent-contrast"
          >
            Start free
          </a>
        </div>
      )}
    </header>
  );
}
