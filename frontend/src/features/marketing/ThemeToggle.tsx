'use client';

import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useUiStore } from '../../store/useAppStore';
import { useResolvedTheme } from '../../lib/theme';
import { ClickPulseOverlay, useClickPulse } from '../../components/ui/MotionPrimitives';

/**
 * Sleek theme control shared by the auth gateway and public views.
 * Writes the circular View Transition origin to the document root so the reveal
 * animation in motion.css expands from the button without React-managed styles.
 */
export function ThemeToggle() {
  const setTheme = useUiStore((state) => state.setTheme);
  const preference = useUiStore((state) => state.theme);
  const resolvedTheme = useResolvedTheme();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { pulses: togglePulses, triggerPulse: triggerTogglePulse, removePulse: removeTogglePulse } =
    useClickPulse();
  const { pulses: sysPulses, triggerPulse: triggerSysPulse, removePulse: removeSysPulse } =
    useClickPulse();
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
    <div className="flex items-center gap-1.5">
      <button
        ref={buttonRef}
        type="button"
        onPointerDown={triggerTogglePulse}
        onClick={toggleTheme}
        aria-label="Toggle theme"
        aria-pressed={isDark}
        title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        className="hp-press inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-secondary)] hover:border-[var(--hp-border-strong)] hover:text-[var(--hp-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-accent)]"
      >
        <ClickPulseOverlay pulses={togglePulses} onDone={removeTogglePulse} />
        {isDark ? (
          <Sun key="sun" className="hp-icon-pop h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <Moon key="moon" className="hp-icon-pop h-4 w-4 shrink-0" aria-hidden="true" />
        )}
      </button>
      <button
        type="button"
        aria-label="Use system theme"
        aria-pressed={preference === 'system'}
        title="Follow system theme"
        onPointerDown={triggerSysPulse}
        onClick={() => setTheme('system')}
        className={`hp-press inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-accent)] ${
          preference === 'system'
            ? 'border-[var(--hp-accent-border)] bg-[var(--hp-accent-soft)] text-[var(--hp-text)]'
            : 'border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-secondary)] hover:border-[var(--hp-border-strong)] hover:text-[var(--hp-text)]'
        }`}
      >
        <ClickPulseOverlay pulses={sysPulses} onDone={removeSysPulse} />
        <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">System</span>
      </button>
    </div>
  );
}
