'use client';

import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import { GithubIcon } from '../../../components/ui/primitives';
import { initiateGitHubOAuth } from '../useSession';
import type { AuthModalState } from '../types/auth';

interface GitHubAuthButtonProps {
  state: AuthModalState;
  destination: string;
  onStart: () => void;
  onError: (message: string) => void;
}

export function GitHubAuthButton({
  state,
  destination,
  onStart,
  onError,
}: GitHubAuthButtonProps) {
  const inFlightRef = useRef(false);
  const redirecting = state === 'redirecting';

  useEffect(() => {
    if (!redirecting) {
      inFlightRef.current = false;
    }
  }, [redirecting]);

  const handleClick = async () => {
    if (inFlightRef.current || redirecting) return;
    inFlightRef.current = true;
    // Commit redirecting UI synchronously before starting top-level navigation.
    flushSync(() => onStart());
    try {
      await initiateGitHubOAuth(destination);
    } catch {
      inFlightRef.current = false;
      onError('Could not start GitHub sign-in. Check your connection and try again.');
    }
  };

  return (
    <button
      type="button"
      autoFocus
      onClick={() => void handleClick()}
      disabled={redirecting}
      aria-busy={redirecting}
      className="hp-press group inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[rgb(var(--accent))] px-4 text-sm font-medium text-[rgb(var(--accent-contrast))] hover:bg-[rgb(var(--accent-bright))] disabled:cursor-not-allowed disabled:opacity-75"
    >
      {redirecting ? (
        <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
      ) : (
        <GithubIcon className="h-4 w-4 shrink-0" />
      )}
      <span>{redirecting ? 'Redirecting to GitHub…' : 'Continue with GitHub'}</span>
      {!redirecting ? (
        <ArrowRight
          className="h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
