'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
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
    exchangingCta: 'Finishing sign-in…',
    successCta: 'Signed in',
    footnote: 'Free tier, no credit card. By continuing you agree to the terms of service and privacy policy.',
  },
  signup: {
    headline: 'Create your Hopper account.',
    sentence: 'Connect GitHub once and every failed run comes back as a diagnosis, not a log.',
    cta: 'Sign up with GitHub',
    busyCta: 'Redirecting to GitHub',
    exchangingCta: 'Finishing sign-up…',
    successCta: 'Signed in',
    footnote: 'Free tier, no credit card. By signing up you agree to the terms of service and privacy policy.',
  },
} as const;

type AuthPhase = 'idle' | 'redirecting' | 'exchanging' | 'success' | 'error';

const index = (value: number): CSSProperties =>
  ({ '--seq-index': value }) as unknown as CSSProperties;

export function AuthScreen({ mode }: { mode: 'signin' | 'signup' }) {
  const copy = COPY[mode];
  const [phase, setPhase] = useState<AuthPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const redirectRef = useRef('/app');
  const busy = phase === 'redirecting' || phase === 'exchanging' || phase === 'success';
  const label =
    phase === 'exchanging' ? copy.exchangingCta : phase === 'success' ? copy.successCta : busy ? copy.busyCta : copy.cta;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    redirectRef.current = sanitizeRedirectPath(params.get('redirect'));

    const oauthError = params.get('error');
    if (oauthError) {
      setPhase('error');
      setError(
        oauthError === 'access_denied'
          ? 'GitHub authorization was cancelled. Press the button to retry.'
          : params.get('error_description') || `GitHub authorization failed (${oauthError}).`,
      );
      return;
    }

    const code = params.get('code');
    if (!code) return;

    setPhase('exchanging');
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
        setPhase('error');
        setError(err.message || 'Failed to complete GitHub authorization.');
      });
  }, []);

  const handleSignIn = () => {
    if (busy) return;
    setError(null);
    setPhase('redirecting');
    window.location.href = '/api/auth/github';
  };

  return (
    <div
      className="relative flex min-h-screen flex-col bg-canvas text-ink antialiased"
      data-auth-state={phase}
    >
      {/* Layer 0 — the same ambient environment the console sits on. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 ambient-aurora opacity-80" />
        <div className="absolute inset-0 ambient-grid" />
        <div className="absolute inset-0 bg-radial-vignette" />
      </div>
      <div
        aria-hidden="true"
        className="seq-enter pointer-events-none absolute inset-x-0 -top-32 mx-auto h-96 max-w-2xl rounded-full bg-accent/15 blur-[120px]"
        style={index(0)}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px edge-highlight"
      />

      <header
        className="seq-enter relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-6 sm:px-6"
        style={index(0)}
      >
        <a href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg brand-surface text-accent-contrast shadow-[0_0_0_1px_rgb(var(--accent)/0.22),0_8px_22px_-10px_rgb(var(--accent)/0.7)]">
            <Bug className="h-4 w-4" size={16} />
          </span>
          Hopper
        </a>
        <Link
          href={mode === 'signin' ? '/signup' : '/login'}
          className="text-sm text-ink-secondary transition-colors duration-fast hover:text-ink"
        >
          {mode === 'signin' ? 'Need an account?' : 'Already have an account?'}
        </Link>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-24 sm:px-6">
        <p
          className="seq-enter mb-4 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-eyebrow text-ink-faint"
          style={index(1)}
        >
          <span aria-hidden="true" className="h-3 w-0.5 rounded-full brand-surface" />
          GitHub OAuth · workspace console
        </p>
        <h1
          className="seq-enter text-[2.5rem] font-semibold leading-[1.08] tracking-display"
          style={index(1)}
        >
          {copy.headline}
        </h1>
        <p className="seq-enter mt-4 text-base leading-relaxed text-ink-secondary" style={index(2)}>
          {copy.sentence}
        </p>

        <button
          type="button"
          onClick={handleSignIn}
          disabled={busy}
          aria-busy={busy}
          className="seq-enter mt-10 inline-flex items-center justify-center rounded-md bg-accent px-6 py-3.5 text-sm font-medium text-accent-contrast shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_1px_2px_rgb(0_0_0/0.45)] transition-[background-color,transform,box-shadow] duration-fast ease-standard hover:bg-accent-bright motion-safe:active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none"
          style={index(3)}
        >
          {/* Two labels share one grid cell so the button never changes width. */}
          <span className="grid">
            <span
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2.5 transition-opacity duration-fast ${
                busy ? 'opacity-0' : 'opacity-100'
              }`}
              aria-hidden={busy}
            >
              <Github className="h-4 w-4" aria-hidden="true" />
              {copy.cta}
            </span>
            <span
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2.5 transition-opacity duration-fast ${
                busy ? 'opacity-100' : 'opacity-0'
              }`}
              aria-hidden={!busy}
            >
              {phase === 'success' ? (
                <Github className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              )}
              {label}
            </span>
          </span>
        </button>

        {error && (
          <p
            key={error}
            role="alert"
            className="notice-enter mt-5 rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger shadow-e1"
          >
            {error}
          </p>
        )}

        <p className="seq-enter mt-8 text-xs leading-relaxed text-ink-muted" style={index(4)}>
          Hopper requests only your account identity and email. Repositories are accessed
          through the GitHub App you install later, and you can revoke access at any time.
        </p>
      </main>

      <footer
        className="seq-enter relative z-10 mx-auto w-full max-w-6xl px-4 pb-8 text-xs text-ink-muted sm:px-6"
        style={index(5)}
      >
        {copy.footnote}
      </footer>
    </div>
  );
}
