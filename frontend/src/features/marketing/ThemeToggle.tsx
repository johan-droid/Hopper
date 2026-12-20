'use client';


import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useUiStore } from '../../store/useAppStore';
import { useResolvedTheme } from '../../lib/theme';

/**
 * The paper/forest theme control shared by the landing navigation and the auth
 * gateway. The reveal origin is written to the document root so the View
 * Transition in landing.css can read it without a React-managed style.
 */
export function ThemeToggle() {
  const setTheme = useUiStore((state) => state.setTheme);
  const preference = useUiStore((state) => state.theme);
  const resolvedTheme = useResolvedTheme();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isDark = resolvedTheme === 'dark';

  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark';
    const apply = () => setTheme(next);
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };

    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }

    const rect = buttonRef.current?.getBoundingClientRect();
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

  return (
    <div className="flex items-center gap-2">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to white theme' : 'Switch to black theme'}
        className="inline-flex h-9 items-center justify-center gap-2 rounded-[3px] border border-hairline px-2 text-xs font-medium text-ink-secondary transition-colors duration-fast ease-standard hover:border-accent/50 hover:text-ink sm:px-3"
      >
        {isDark ? (
          <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">{isDark ? 'White theme' : 'Black theme'}</span>
      </button>
      <button
        type="button"
        aria-label="Use system theme"
        aria-pressed={preference === 'system'}
        onClick={() => setTheme('system')}
        className={`inline-flex h-9 items-center justify-center gap-2 rounded-[3px] border border-hairline px-2 text-xs font-medium text-ink-secondary transition-colors duration-fast ease-standard hover:border-accent/50 hover:text-ink sm:px-3 ${
          preference === 'system' ? 'bg-accent/10 text-ink' : ''
        }`}
      >
        <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">System</span>
      </button>
    </div>
  );
}
