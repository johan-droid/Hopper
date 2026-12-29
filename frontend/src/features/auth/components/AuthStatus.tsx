'use client';

import { AlertCircle, Loader2 } from 'lucide-react';
import type { AuthModalState } from '../types/auth';

interface AuthStatusProps {
  state: AuthModalState;
  error: string | null;
}

export function AuthStatus({ state, error }: AuthStatusProps) {
  if (state === 'error' && error) {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="hp-alert-enter flex items-start gap-2.5 rounded-lg border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-[12.5px] leading-[1.5] text-danger"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{error}</span>
      </div>
    );
  }

  if (state === 'redirecting') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-2.5 rounded-lg border border-hairline bg-overlay/50 px-3.5 py-2.5 text-[12.5px] text-ink-secondary"
      >
        <Loader2 className="h-4 w-4 shrink-0 text-accent motion-safe:animate-spin" aria-hidden="true" />
        <span>Redirecting to GitHub to review and authorize access…</span>
      </div>
    );
  }

  return null;
}
