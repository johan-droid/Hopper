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

/**
 * The gateway screen as a bento that fills the viewport: the action takes the
 * wide tile, and the two narrow tiles state what the handshake reads and what
 * it never touches.
 */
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
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px edge-highlight" />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-6 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Bug className="h-4 w-4" aria-hidden="true" />
          </span>
          Hopper
        </Link>
        <Link
          href={mode === 'signin' ? '/signup' : '/login'}
          className="text-sm whitespace-nowrap text-ink-secondary transition-colors duration-fast hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {mode === 'signin' ? 'Need an account?' : 'Already have an account?'}
        </Link>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 px-4 pb-6 sm:px-6">
        <section className="grid w-full items-stretch gap-4 lg:min-h-[calc(100dvh-9.5rem)] lg:grid-cols-12">
          {/* The action tile: the only filled control on the screen. */}
          <div className="flex flex-col justify-center rounded-xl border border-hairline px-6 py-10 sm:px-10 lg:col-span-7 lg:py-12">
            <h1
              className="seq-enter max-w-[16ch] text-[2.25rem] leading-[1.05] font-semibold tracking-display text-balance break-words sm:text-[2.75rem]"
              style={index(1)}
            >
              {copy.headline}
            </h1>
            <p
              className="seq-enter mt-5 max-w-[44ch] text-[1rem] leading-relaxed text-ink-secondary"
              style={index(2)}
            >
              {copy.sentence}
            </p>

            <button
              type="button"
              onClick={handleSignIn}
              disabled={busy}
              aria-busy={busy}
              className="seq-enter mt-8 inline-flex h-12 w-full items-center justify-center rounded-md bg-accent px-6 text-sm font-medium text-accent-contrast transition-colors duration-fast ease-standard hover:bg-accent-bright active:bg-accent-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-safe:active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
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
                    <Loader2
                      className="h-4 w-4 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  )}
                  {label}
                </span>
              </span>
            </button>

            {error && (
              <p
                key={error}
                role="alert"
                className="notice-enter mt-5 max-w-[42ch] rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger shadow-e1"
              >
                {error}
              </p>
            )}

            <p
              className="seq-enter mt-6 max-w-[44ch] text-xs leading-relaxed text-ink-muted"
              style={index(4)}
            >
              {copy.footnote}
            </p>
            <p className="mt-3 text-xs text-ink-muted">
              Hopper CI/CD failure diagnosis, Apache-2.0.
            </p>
          </div>

          {/* The handshake's two facts, as a tall panel beside the action. */}
          <div className="seq-enter surface flex flex-col justify-between rounded-xl p-6 sm:p-8 lg:col-span-5" style={index(2)}>
            <dl>
              <dt className="text-sm font-medium text-ink">What you grant</dt>
              <dd className="mt-3 flex flex-wrap gap-2">
                <code className="rounded border border-hairline px-2 py-1 font-mono text-xs text-ink-secondary">
                  read:user
                </code>
                <code className="rounded border border-hairline px-2 py-1 font-mono text-xs text-ink-secondary">
                  user:email
                </code>
              </dd>
              <dd className="mt-4 max-w-[38ch] text-sm leading-relaxed text-ink-secondary">
                Your account identity and email. Nothing reads your code.
              </dd>
            </dl>

            <dl className="mt-8 border-t border-hairline pt-6">
              <dt className="text-sm font-medium text-ink">What stays private</dt>
              <dd className="mt-3 max-w-[38ch] text-sm leading-relaxed text-ink-secondary">
                Repositories come from the GitHub App you install later, per repository.
                Revoke access any time.
              </dd>
            </dl>
          </div>
        </section>
      </main>

    </div>
  );
}
