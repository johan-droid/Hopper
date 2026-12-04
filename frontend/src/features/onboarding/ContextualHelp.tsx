import React, { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface ContextualHelpProps {
  title: string;
  body: string;
  className?: string;
}

/**
 * Accessible contextual help popover explaining unfamiliar Hopper concepts
 * (e.g. failure signatures, flakiness, workspace health, AI configuration)
 * without cluttering the interface.
 */
export const ContextualHelp: React.FC<ContextualHelpProps> = ({ title, body, className }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  return (
    <span ref={containerRef} className={cn('relative inline-flex items-center', className)}>
      <button
        type="button"
        aria-label={`Explain ${title}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-overlay hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden />
      </button>

      {open ? (
        <div
          id={id}
          role="dialog"
          aria-label={title}
          className="dropdown-enter absolute left-0 top-full z-layer-floating mt-1.5 w-64 max-w-[calc(100vw-2rem)] origin-top-left rounded-md border border-hairline bg-raised p-3 text-left shadow-raised sm:w-72"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold text-ink">{title}</p>
            <button
              type="button"
              aria-label={`Close ${title} explanation`}
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-ink-muted hover:text-ink"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{body}</p>
        </div>
      ) : null}
    </span>
  );
};
