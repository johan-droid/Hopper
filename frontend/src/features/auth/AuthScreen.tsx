'use client';

import { useEffect, useRef, useState } from 'react';
import { Bug, Github, Loader2 } from 'lucide-react';

const SESSION_TOKEN_KEY = 'hopper_auth_token';

/** Only allow same-site relative redirect targets. */
function sanitizeRedirectPath(candidate: string | null): string {
  if (candidate && candidate.startsWith('/') && !candidate.startsWith('//')) {
    return candidate;
  }
  return '/app';
}

const COPY = {
  signin: {
    headline: 'Sign in to Hopper.',
    sentence: 'One GitHub account, every failed run diagnosed the moment it goes red.',
    cta: 'Sign in with GitHub',
    busyCta: 'Redirecting to GitHub',
    footnote: 'Free tier, no credit card. By continuing you agree to the terms of service and privacy policy.',
  },
  signup: {
    headline: 'Create your Hopper account.',
    sentence: 'Connect GitHub once and every failed run comes back as a diagnosis, not a log.',
    cta: 'Sign up with GitHub',
    busyCta: 'Redirecting to GitHub',
    footnote: 'Free tier, no credit card. By signing up you agree to the terms of service and privacy policy.',
  },
} as const;

export function AuthScreen({ mode }: { mode: 'signin' | 'signup' }) {
  const copy = COPY[mode];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const redirectRef = useRef('/app');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    redirectRef.current = sanitizeRedirectPath(params.get('redirect'));

    const oauthError = params.get('error');
    if (oauthError) {
      setError(
        oauthError === 'access_denied'
          ? 'GitHub authorization was cancelled. Press the button to retry.'
          : params.get('error_description') || `GitHub authorization failed (${oauthError}).`,
      );
      return;
    }

    const token = params.get('token');
    if (token) {
      localStorage.setItem(SESSION_TOKEN_KEY, token);
      window.location.replace(redirectRef.current);
      return;
    }

    const code = params.get('code');
    if (!code) return;

    setBusy(true);
    setError(null);
    const callbackUrl = `/api/auth/github/callback?code=${encodeURIComponent(code)}${
      params.get('state') ? `&state=${encodeURIComponent(params.get('state') as string)}` : ''
    }`;

    fetch(callbackUrl, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(
            data.error?.message || data.message || `GitHub authorization failed (HTTP ${res.status}).`,
          );
        }
        return res.json();
      })
      .then((data: { token?: string }) => {
        if (!data.token) {
          throw new Error('No session token returned from GitHub authorization.');
        }
        localStorage.setItem(SESSION_TOKEN_KEY, data.token);
        window.location.replace(redirectRef.current);
      })
      .catch((err: Error) => {
        setBusy(false);
        setError(err.message || 'Failed to complete GitHub authorization.');
      });
  }, []);

  const handleSignIn = () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    window.location.href = '/api/auth/github';
  };

  return (
    <div className="theme-solar relative flex min-h-screen flex-col bg-canvas text-ink antialiased">
      {/* Ambient solar glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-32 mx-auto h-96 max-w-2xl rounded-full bg-accent/15 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent"
      />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-6 sm:px-6">
        <a href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Bug className="h-4 w-4" size={16} />
          </span>
          Hopper
        </a>
        <a
          href={mode === 'signin' ? '/signup' : '/login'}
          className="text-sm text-ink-secondary transition-colors hover:text-ink"
        >
          {mode === 'signin' ? 'Need an account?' : 'Already have an account?'}
        </a>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-24 sm:px-6">
        <h1 className="text-4xl font-semibold leading-tight tracking-tight">{copy.headline}</h1>
        <p className="mt-4 text-base leading-relaxed text-ink-secondary">{copy.sentence}</p>

        <button
          type="button"
          onClick={handleSignIn}
          disabled={busy}
          className="mt-10 inline-flex items-center justify-center gap-2.5 rounded-md bg-accent px-6 py-3.5 text-sm font-medium text-accent-contrast transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Github className="h-4 w-4" aria-hidden="true" />
          )}
          {busy ? copy.busyCta : copy.cta}
        </button>

        {error && (
          <p role="alert" className="mt-5 rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            {error}
          </p>
        )}

        <p className="mt-8 text-xs leading-relaxed text-ink-muted">
          Hopper requests only your account identity and email. Repositories are accessed
          through the GitHub App you install later, and you can revoke access at any time.
        </p>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-8 text-xs text-ink-muted sm:px-6">
        {copy.footnote}
      </footer>
    </div>
  );
}
