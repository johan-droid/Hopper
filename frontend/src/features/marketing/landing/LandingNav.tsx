'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { ClickPulseOverlay, useClickPulse } from '../../../components/ui/MotionPrimitives';
import { HopperBadge } from '../brand';
import { ROUTES } from '../../../lib/routes';
import { useResolvedTheme } from '../../../lib/theme';
import { useUiStore } from '../../../store/useAppStore';
import { useAuthModalStore } from '../../auth/hooks/useAuthModal';
import { useSession } from '../../auth/useSession';

const NAV_LINKS = [
  { label: 'Features', href: '#bento-features' },
  { label: 'Inspector', href: '#inspector-preview' },
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Security', href: '#security-architecture' },
] as const;

export function LandingNav() {
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const themeBtnRef = useRef<HTMLButtonElement>(null);
  const { isAuthenticated } = useSession();
  const openAuthModal = useAuthModalStore((state) => state.openModal);
  const setTheme = useUiStore((state) => state.setTheme);
  const resolvedTheme = useResolvedTheme();
  const isDark = resolvedTheme === 'dark';
  const { pulses: themePulses, triggerPulse: triggerThemePulse, removePulse: removeThemePulse } =
    useClickPulse();

  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark';
    const apply = () => setTheme(next);
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };

    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }

    const rect = themeBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const radius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--lh-reveal-x', `${x}px`);
      rootStyle.setProperty('--lh-reveal-y', `${y}px`);
      rootStyle.setProperty('--lh-reveal-r', `${radius}px`);
    }
    doc.startViewTransition(() => flushSync(apply));
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (headerRef.current && !headerRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [menuOpen]);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 h-14 border-b border-[var(--lp-border)] bg-[var(--lp-bg)]/85 backdrop-blur-md"
    >
      <div className="mx-auto flex h-full w-full max-w-[1160px] items-center justify-between gap-4 px-5 sm:px-8">
        <a
          href={ROUTES.landing}
          className="inline-flex shrink-0 items-center gap-2 text-[14px] font-semibold tracking-[-0.02em] text-[var(--lp-text)] whitespace-nowrap"
        >
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-[var(--lp-border)]">
            <HopperBadge className="h-6 w-6" />
          </span>
          <span>Hopper</span>
        </a>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-6 text-[13px]">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-[var(--lp-text-secondary)] transition-colors duration-150 hover:text-[var(--lp-text)] whitespace-nowrap"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            ref={themeBtnRef}
            type="button"
            onPointerDown={triggerThemePulse}
            onClick={toggleTheme}
            aria-label="Toggle theme"
            aria-pressed={isDark}
            className="hp-press inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--lp-text-secondary)] hover:bg-[var(--lp-elevated)] hover:text-[var(--lp-text)]"
          >
            <ClickPulseOverlay pulses={themePulses} onDone={removeThemePulse} />
            {isDark ? (
              <Sun key="sun" className="hp-icon-pop h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon key="moon" className="hp-icon-pop h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <div className="hidden md:flex items-center gap-2">
            {isAuthenticated ? (
              <a
                href={ROUTES.overview}
                className="hp-press inline-flex h-8 items-center justify-center rounded-md bg-[var(--lp-accent)] px-3.5 text-[13px] font-medium text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)] whitespace-nowrap"
              >
                Open Dashboard
              </a>
            ) : (
              <>
                <a
                  href={ROUTES.login}
                  onClick={(e) => {
                    e.preventDefault();
                    openAuthModal({ mode: 'signin', destination: ROUTES.overview, openerEl: e.currentTarget });
                  }}
                  className="hp-press inline-flex h-8 items-center justify-center rounded-md px-2.5 text-[13px] font-medium text-[var(--lp-text-secondary)] hover:text-[var(--lp-text)] whitespace-nowrap"
                >
                  Sign in
                </a>
                <a
                  href={ROUTES.signup}
                  onClick={(e) => {
                    e.preventDefault();
                    openAuthModal({ mode: 'signup', destination: ROUTES.overview, openerEl: e.currentTarget });
                  }}
                  className="hp-press inline-flex h-8 items-center justify-center rounded-md bg-[var(--lp-accent)] px-3.5 text-[13px] font-medium text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)] whitespace-nowrap"
                >
                  Get started
                </a>
              </>
            )}
          </div>

          <button
            ref={triggerRef}
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            className="hp-press inline-flex md:hidden h-8 w-8 items-center justify-center rounded-md border border-[var(--lp-border)] bg-[var(--lp-surface)] text-[var(--lp-text)] hover:border-[var(--lp-border-strong)]"
          >
            {menuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div
          id="mobile-menu"
          className="md:hidden border-b border-[var(--lp-border)] bg-[var(--lp-surface)] shadow-lg"
        >
          <nav aria-label="Mobile" className="mx-auto w-full max-w-[1160px] px-5 py-3 space-y-0.5">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                className="block rounded-md px-3 py-2.5 text-sm font-medium text-[var(--lp-text-secondary)] transition-colors hover:bg-[var(--lp-elevated)] hover:text-[var(--lp-text)]"
              >
                {link.label}
              </a>
            ))}
            <div className="pt-3 mt-2 border-t border-[var(--lp-border)] flex flex-col gap-2">
              {isAuthenticated ? (
                <a
                  href={ROUTES.overview}
                  onClick={() => setMenuOpen(false)}
                  className="inline-flex h-10 w-full items-center justify-center rounded-md bg-[var(--lp-accent)] px-4 text-sm font-medium text-[var(--lp-accent-fg)] transition-colors hover:bg-[var(--lp-accent-hover)]"
                >
                  Open Dashboard
                </a>
              ) : (
                <>
                  <a
                    href={ROUTES.login}
                    onClick={(e) => {
                      e.preventDefault();
                      setMenuOpen(false);
                      openAuthModal({ mode: 'signin', destination: ROUTES.overview, openerEl: triggerRef.current });
                    }}
                    className="inline-flex h-10 w-full items-center justify-center rounded-md border border-[var(--lp-border)] bg-[var(--lp-elevated)] px-4 text-sm font-medium text-[var(--lp-text)] transition-colors hover:border-[var(--lp-border-strong)]"
                  >
                    Sign in
                  </a>
                  <a
                    href={ROUTES.signup}
                    onClick={(e) => {
                      e.preventDefault();
                      setMenuOpen(false);
                      openAuthModal({ mode: 'signup', destination: ROUTES.overview, openerEl: triggerRef.current });
                    }}
                    className="inline-flex h-10 w-full items-center justify-center rounded-md bg-[var(--lp-accent)] px-4 text-sm font-medium text-[var(--lp-accent-fg)] transition-colors hover:bg-[var(--lp-accent-hover)]"
                  >
                    Get started
                  </a>
                </>
              )}
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
