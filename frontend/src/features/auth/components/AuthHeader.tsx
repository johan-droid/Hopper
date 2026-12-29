'use client';

import { X } from 'lucide-react';
import { HopperBadge } from '../../marketing/brand';
import type { AuthModalMode } from '../types/auth';

interface AuthHeaderProps {
  mode: AuthModalMode;
  titleId: string;
  descriptionId: string;
  onClose: () => void;
  disabled?: boolean;
}

export function AuthHeader({
  mode,
  titleId,
  descriptionId,
  onClose,
  disabled = false,
}: AuthHeaderProps) {
  const description =
    mode === 'signup'
      ? 'Sign in with GitHub to create your personal Hopper workspace automatically.'
      : 'Sign in with GitHub to inspect CI failures, history, and diagnoses.';

  return (
    <div className="flex items-start justify-between gap-4 border-b border-hairline px-5 pt-5 pb-4 sm:px-6">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-hairline bg-overlay">
            <HopperBadge className="h-6 w-6" />
          </span>
          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-muted">
            Hopper · GitHub Auth
          </span>
        </div>

        <h1
          id={titleId}
          className="mt-3 text-[20px] font-semibold tracking-[-0.025em] leading-[1.2] text-ink"
        >
          Welcome to Hopper
        </h1>

        <p
          id={descriptionId}
          className="mt-1.5 text-[13.5px] leading-[1.5] text-ink-secondary"
        >
          {description}
        </p>
      </div>

      <button
        type="button"
        onClick={onClose}
        disabled={disabled}
        aria-label="Close authentication dialog"
        className="hp-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-transparent text-ink-muted hover:border-hairline hover:bg-overlay hover:text-ink disabled:pointer-events-none disabled:opacity-50"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
