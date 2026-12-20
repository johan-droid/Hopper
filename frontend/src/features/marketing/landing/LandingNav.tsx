'use client';


import { useEffect, useState } from 'react';
import { ThemeToggle } from '../ThemeToggle';
import { HopperBadge } from '../brand';

const NAV_LINKS = [
  { label: 'Features', href: '#bento-features' },
  { label: 'Inspector', href: '#inspector-preview' },
  { label: 'How it works', href: '#how-it-works' },
];

export function LandingNav() {
  const [menuOpen, setMenuOpen] = useState(false);

  // Mobile menu click closes on link press
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      // TypeScript-safe check: Node.offsetParent exists on real DOM nodes
      const isHeader = target instanceof HTMLElement && target.closest ? target.closest('header') : null;
      const isButton = target instanceof HTMLElement && target.closest ? target.closest('button') : null;
      if (isHeader || isButton) return;
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  // Escape key closes mobile menu
  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  return (
    <>
      <header
        className="sticky top-0 z-40 h-16 border-b border-[var(--lp-border)] bg-[var(--lp-bg)]/85 backdrop-blur-md"
      >
        <nav
          aria-label="Main"
          className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6"
        >
          <a
            href="#top"
            className="flex items-center gap-2.5 text-[1.0625rem] font-semibold tracking-[-0.03em] whitespace-nowrap text-[var(--lp-text)]"
          >
            <HopperBadge className="h-9 w-9 shrink-0" />Hopper
          </a>

          <div className="hidden items-center gap-5 lg:flex lg:gap-7">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                aria-current={false}
                className="group relative flex items-center gap-1.5 text-sm whitespace-nowrap transition-colors duration-fast text-[var(--lp-text-secondary)] hover:text-[var(--lp-text)]"
              >
                <span
                  aria-hidden="true"
                  className="lh-pixel h-1.5 w-1.5 transition-opacity duration-fast opacity-0"
                />
                {link.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />

            {/* CTA: Sign in + Get Started (landing page - unauthenticated) */}
            <>
              <a
                href="/login"
                className="rounded-[3px] px-2 py-2 text-sm whitespace-nowrap text-[var(--lp-text-secondary)] transition-colors duration-fast hover:text-[var(--lp-text)]"
              >
                Sign in
              </a>
              <a
                href="/login"
                className="h-9 px-4 rounded-lg bg-[var(--lp-accent)] text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)] text-sm font-semibold"
              >
                Get Started
              </a>
            </>
          </div>
        </nav>
      </header>

      {menuOpen && (
        <div
          id="mobile-menu"
          className="border-t border-[var(--lp-border)] bg-[var(--lp-bg)] px-4 pt-2 pb-4 lg:hidden"
        >
          <div className="p-4 pt-2 pb-4">
            <ThemeToggle />
            <span className="text-sm text-[var(--lp-text-muted)]">Theme</span>
            <a
              href="/login"
              className="mt-1 block rounded-[3px] px-2 py-3 text-sm text-[var(--lp-text-secondary)] hover:bg-[var(--lp-surface)] hover:text-[var(--lp-text)]"
            >
              Sign in
            </a>
            <a
              href="/login"
              className="lh-btn lh-btn-primary lh-btn-sm mt-2 w-full"
            >
              Get Started
            </a>
          </div>
        </div>
      )}
    </>
  );
}