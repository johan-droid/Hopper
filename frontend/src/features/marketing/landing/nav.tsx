'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Github, Menu, X } from 'lucide-react';
import { useAnimatedPresence } from '../../../components/ui/motion';
import { HopperBadge } from '../brand';
import { ThemeToggle } from '../ThemeToggle';

const PAPER_TOGGLE =
  'border-lh-ink/20 text-lh-ink-2 hover:border-lh-ink/45 hover:text-lh-ink';

const NAV_LINKS = [
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Capabilities', href: '#capabilities' },
  { label: 'Security', href: '#security' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

const REPO_URL = 'https://github.com/johan-droid/Hopper';

export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, exiting } = useAnimatedPresence(menuOpen, 160);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Active-section indication: one observer, recreated only if the sections
  // themselves change (they do not).
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const sections = NAV_LINKS.map((link) => document.getElementById(link.href.slice(1))).filter(
      (section): section is HTMLElement => section !== null
    );
    if (sections.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const mostVisible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (mostVisible) setActive(mostVisible.target.id);
      },
      { rootMargin: '-45% 0px -45% 0px', threshold: [0, 0.25, 0.5, 1] }
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  // Escape and outside-click dismissal with focus restoration.
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (headerRef.current && !headerRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [menuOpen]);

  // Move focus into the open drawer so keyboard users land on the menu.
  useEffect(() => {
    if (!menuOpen) return;
    panelRef.current?.querySelector<HTMLAnchorElement>('a')?.focus();
  }, [menuOpen]);

  return (
    <header
      ref={headerRef}
      className={`seq-enter fixed inset-x-0 top-0 z-50 border-b transition-[background-color,border-color] duration-page ease-standard ${
        scrolled || menuOpen
          ? 'border-lh-ink/15 bg-lh-paper/90 backdrop-blur-xl'
          : 'border-transparent'
      }`}
      style={{ '--seq-index': 0 } as CSSProperties}
    >
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6"
      >
        <a
          href="#top"
          className="flex items-center gap-2.5 text-[1.0625rem] font-semibold tracking-[-0.03em] whitespace-nowrap text-lh-ink"
        >
          <HopperBadge className="h-9 w-9 shrink-0" />
          Hopper
        </a>

        <div className="hidden items-center gap-5 lg:flex lg:gap-7">
          {NAV_LINKS.map((link) => {
            const isActive = active === link.href.slice(1);
            return (
              <a
                key={link.href}
                href={link.href}
                aria-current={isActive ? 'true' : undefined}
                className={`group relative flex items-center gap-1.5 text-sm whitespace-nowrap transition-colors duration-fast ${
                  isActive ? 'text-lh-ink' : 'text-lh-ink-2 hover:text-lh-ink'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`lh-pixel h-1.5 w-1.5 transition-opacity duration-fast ${
                    isActive ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                {link.label}
              </a>
            );
          })}
        </div>

        <div className="hidden items-center gap-2 lg:flex lg:gap-4">
          <ThemeToggle className={PAPER_TOGGLE} />
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 text-sm whitespace-nowrap text-lh-ink-2 transition-colors duration-fast hover:text-lh-ink lg:flex"
          >
            <Github className="h-4 w-4" aria-hidden="true" />
            GitHub
          </a>
          <a
            href="/login"
            className="rounded-[3px] px-2 py-2 text-sm whitespace-nowrap text-lh-ink-2 transition-colors duration-fast hover:text-lh-ink lg:px-3"
          >
            Sign in
          </a>
          <a href="/signup" className="lh-btn lh-btn-primary lh-btn-sm">
            Start free
          </a>
        </div>

        <button
          ref={triggerRef}
          type="button"
          className="relative flex h-9 w-9 items-center justify-center rounded-[3px] text-lh-ink-2 transition-colors duration-fast hover:text-lh-ink disabled:cursor-not-allowed disabled:opacity-60 lg:hidden"
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Menu
            className={`absolute h-5 w-5 transition-[opacity,transform] duration-fast ease-standard ${
              menuOpen ? 'rotate-90 opacity-0' : 'rotate-0 opacity-100'
            }`}
            aria-hidden="true"
          />
          <X
            className={`absolute h-5 w-5 transition-[opacity,transform] duration-fast ease-standard ${
              menuOpen ? 'rotate-0 opacity-100' : '-rotate-90 opacity-0'
            }`}
            aria-hidden="true"
          />
        </button>
      </nav>

      {mounted && (
        <div
          ref={panelRef}
          id="mobile-menu"
          className={`border-t border-lh-ink/15 bg-lh-paper px-4 pt-2 pb-4 lg:hidden ${
            exiting ? 'drawer-exit pointer-events-none' : 'drawer-enter'
          }`}
        >
          {NAV_LINKS.map((link) => {
            const isActive = active === link.href.slice(1);
            return (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                aria-current={isActive ? 'true' : undefined}
                className={`flex items-center gap-2 rounded-[3px] px-2 py-3 text-sm whitespace-nowrap transition-colors duration-instant ${
                  isActive
                    ? 'bg-lh-paper-2 text-lh-ink'
                    : 'text-lh-ink-2 hover:bg-lh-paper-2 hover:text-lh-ink'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`lh-pixel h-1.5 w-1.5 transition-opacity duration-instant ${
                    isActive ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                {link.label}
              </a>
            );
          })}
          <div className="mt-1 flex items-center gap-2 px-2">
            <ThemeToggle className={PAPER_TOGGLE} />
            <span className="text-sm text-lh-ink-2">Theme</span>
          </div>
          <a
            href="/login"
            className="mt-1 block rounded-[3px] px-2 py-3 text-sm text-lh-ink-2 hover:bg-lh-paper-2 hover:text-lh-ink"
          >
            Sign in
          </a>
          <a href="/signup" className="lh-btn lh-btn-primary lh-btn-sm mt-2 w-full">
            Start free
          </a>
        </div>
      )}
    </header>
  );
}
