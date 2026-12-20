'use client';

import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../../api/client';
import { signOut, useSessionStore } from './useSession';
import { TactileButton } from '../../components/ui/MotionPrimitives';

/**
 * Post-OAuth age attestation gate.
 * Renders only when the backend explicitly returns `ageAttested: false`
 * (e.g., first-time sign-ins via /login or direct /api/auth/github requests).
 */
export const AgeAttestationGate: React.FC = () => {
  const session = useSessionStore((state) => state.session);
  const setAgeAttested = useSessionStore((state) => state.setAgeAttested);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session || session.ageAttested !== false) {
    return null;
  }

  const handleConfirm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!checked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.submitAgeAttestation();
      if (result.ageAttested) {
        setAgeAttested(true);
      } else {
        setError('Could not record your age confirmation. Please try again.');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not record your age confirmation. Please retry.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-attestation-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-scrim/75 p-4 backdrop-blur-sm"
    >
      <form
        onSubmit={handleConfirm}
        className="hp-pop-in w-full max-w-md rounded-2xl border border-hairline bg-raised p-6 shadow-e4"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-accent/10 text-accent">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 id="age-attestation-title" className="text-base font-semibold text-ink">
            Confirm minimum age requirement
          </h2>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
          Hopper is not intended for children under 13. Before continuing to your workspace, please
          confirm that you are at least 13 years old.
        </p>

        <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-lg border border-hairline bg-inset px-3 py-2.5 text-xs text-ink">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            className="h-4 w-4 rounded border-hairline-strong accent-[rgb(var(--accent))]"
          />
          <span>I confirm that I am 13 years of age or older.</span>
        </label>

        {error ? (
          <p
            role="alert"
            className="hp-alert-enter mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void signOut()}
            className="hp-press h-9 rounded-lg border border-hairline px-3 text-xs font-medium text-ink-secondary hover:bg-overlay hover:text-ink"
          >
            Sign out
          </button>
          <TactileButton
            type="submit"
            loading={busy}
            disabled={!checked || busy}
            className="h-9 rounded-lg bg-[var(--hp-accent)] px-4 text-xs font-semibold text-[var(--hp-accent-fg)] hover:bg-[var(--hp-accent-hover)]"
          >
            Continue
          </TactileButton>
        </div>
      </form>
    </div>
  );
};
