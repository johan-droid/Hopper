import React, { useId, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { MotionDropdown } from '../../components/ui/motion';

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
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <span className={cn('relative inline-flex items-center', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Explain ${title}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted transition-colors duration-fast hover:bg-overlay hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden />
      </button>

      <MotionDropdown
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        origin="top-left"
        role="dialog"
        id={id}
        ariaLabel={title}
        className="mt-1.5 w-64 max-w-[calc(100vw-2rem)] p-3 text-left sm:w-72"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-ink">{title}</p>
          <button
            type="button"
            aria-label={`Close ${title} explanation`}
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
            className="rounded p-0.5 text-ink-muted transition-colors duration-instant hover:text-ink"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{body}</p>
      </MotionDropdown>
    </span>
  );
};
