'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, Github, RefreshCw, Terminal } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { HopperBadge } from '../marketing/brand';
import { ThemeToggle } from '../marketing/ThemeToggle';
import { TactileButton } from '../../components/ui/MotionPrimitives';
import { AccessSummary } from './components/AccessSummary';
import {
  initiateGitHubOAuth,
  retrySignOut,
  sanitizeRedirectPath,
  signInWithDevAccount,
  useSessionStore,
} from './useSession';
import { describeAuthError, describeOAuthCallbackError } from './auth-errors';
import { useResolvedTheme } from '../../lib/theme';

const COPY = {
  signin: {
    headline: 'Welcome to Hopper',
    sentence: 'Understand your CI failures. Fix what matters.',
    cta: 'Sign in with GitHub',
    busyCta: 'Redirecting to GitHub…',
    exchangingCta: 'Completing sign-in…',
    successCta: 'Signed in',
  },
  signup: {
    headline: 'Create your Hopper account',
    sentence: 'Understand your CI failures. Fix what matters.',
    cta: 'Sign in with GitHub',
    busyCta: 'Redirecting to GitHub…',
    exchangingCta: 'Completing sign-in…',
    successCta: 'Signed in',
  },
} as const;

type AuthPhase = 'idle' | 'redirecting' | 'exchanging' | 'success' | 'error';

const stagger = (value: number): CSSProperties =>
  ({ '--stagger': value }) as CSSProperties;

export function AuthScreen({ mode }: { mode: 'signin' | 'signup' }) {
  const copy = COPY[mode];
  const [phase, setPhase] = useState<AuthPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const resolvedTheme = useResolvedTheme();
  const redirectRef = useRef('/app');
  const busy = phase === 'redirecting' || phase === 'exchanging' || phase === 'success';
  const label =
    phase === 'exchanging'
      ? copy.exchangingCta
      : phase === 'success'
        ? copy.successCta
        : busy
          ? copy.busyCta
          : copy.cta;
  const [ageVerified, setAgeVerified] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [devLogin, setDevLogin] = useState('dev-user');
  const [devBusy, setDevBusy] = useState(false);
  const queryClient = useQueryClient();
  const pendingSignOutRetry = useSessionStore((state) => state.pendingSignOutRetry);
  const [retryBusy, setRetryBusy] = useState(false);
  const isDev = process.env.NODE_ENV === 'development';

  const handleRetrySignOut = async () => {
    if (retryBusy) return;
    setRetryBusy(true);
    try {
      const result = await retrySignOut(queryClient);
      if (!result.serverRevoked) {
        setError(
          result.message ??
            'Server-side session revocation still could not be confirmed. Retry again.'
        );
      } else {
        setError(null);
      }
    } finally {
      setRetryBusy(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    redirectRef.current = sanitizeRedirectPath(params.get('redirect'));

    const oauthError = params.get('error');
    if (oauthError) {
      setPhase('error');
      setError(describeOAuthCallbackError(oauthError, params.get('error_description')));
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
            describeAuthError({
              status: res.status,
              code: data.error?.code,
              message: data.error?.message || data.message,
            })
          );
        }
        return res.json();
      })
      .then((data: { success?: boolean }) => {
        if (data && data.success === false) {
          throw new Error('GitHub authorization did not establish a session.');
        }
        // The backend set the HttpOnly `hopper_session` cookie; never persist a token in JS storage.
        window.location.replace(redirectRef.current);
      })
      .catch((err: Error) => {
        setPhase('error');
        setError(err.message || 'Failed to complete GitHub authorization.');
      });
  }, []);

  const handleSignIn = async () => {
    if (busy) return;
    setError(null);
    setPhase('redirecting');
    try {
      await initiateGitHubOAuth(redirectRef.current, {
        ageVerified: mode === 'signup' ? ageVerified : false,
      });
    } catch (err) {
      setPhase('error');
      setError(err instanceof Error ? err.message : 'Unable to start GitHub OAuth.');
    }
  };

  const handleDevLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isDev || devBusy) return;
    setError(null);
    setDevBusy(true);
    try {
      await signInWithDevAccount(devLogin.trim() || undefined);
      window.location.replace(redirectRef.current);
    } catch (err) {
      setPhase('error');
      setError(err instanceof Error ? err.message : 'Development sign-in failed.');
    } finally {
      setDevBusy(false);
    }
  };

  return (
    <div
      className="relative flex min-h-screen w-full flex-col overflow-x-clip bg-[var(--hp-bg)] text-[var(--hp-text)] antialiased"
      data-theme={resolvedTheme}
      data-auth-state={phase}
    >
      <div aria-hidden="true" className="hp-auth-dots pointer-events-none absolute inset-0 opacity-60" />

      <header className="relative z-10 mx-auto flex w-full max-w-[1160px] items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Link
          href="/"
          className="hp-press inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] font-medium text-[var(--hp-text-secondary)] hover:bg-[var(--hp-elevated)] hover:text-[var(--hp-text)] whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Back to Hopper</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[400px] flex-1 flex-col items-center justify-center px-5 py-10 sm:px-6">
        <div className="hp-enter flex flex-col items-center text-center" style={stagger(0)}>
          <div className="inline-flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)]">
              <HopperBadge className="h-6 w-6" />
            </span>
            <span className="text-[13px] font-semibold tracking-[0.06em] uppercase text-[var(--hp-text-secondary)]">
              Hopper
            </span>
          </div>

          <h1 className="mt-6 text-[26px] font-semibold tracking-[-0.03em] leading-[1.15] text-[var(--hp-text)]">
            {copy.headline}
          </h1>

          <p className="mt-2 max-w-[40ch] text-balance text-[14px] leading-[1.55] text-[var(--hp-text-secondary)]">
            {copy.sentence}
          </p>
        </div>

        <div
          className="hp-enter mt-7 w-full rounded-xl border border-[var(--hp-border)] bg-[var(--hp-surface)] p-6 shadow-sm"
          style={stagger(1)}
        >
          <AccessSummary />

          {mode === 'signup' ? (
            <label className="mt-5 flex cursor-pointer items-center gap-2.5 border-t border-[var(--hp-border)] pt-4 text-xs text-[var(--hp-text-secondary)]">
              <input
                type="checkbox"
                checked={ageVerified}
                onChange={(e) => setAgeVerified(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--hp-border-strong)] accent-[var(--hp-accent)]"
              />
              <span>I am 13 years of age or older</span>
            </label>
          ) : null}

          {pendingSignOutRetry ? (
            <div
              role="status"
              aria-live="polite"
              className="hp-alert-enter mt-5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200"
            >
              <p className="font-semibold">Finish signing out</p>
              <p className="mt-1">
                Your local session is cleared, but server revocation could not be confirmed.
              </p>
              <TactileButton
                type="button"
                loading={retryBusy}
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleRetrySignOut()}
                className="mt-2.5 h-8 rounded-md border border-amber-500/40 bg-[var(--hp-bg)] px-3 text-xs font-medium text-[var(--hp-text)] hover:border-amber-500/60"
              >
                {retryBusy ? 'Retrying…' : 'Retry Sign Out'}
              </TactileButton>
            </div>
          ) : null}

          {error ? (
            <p
              key={error}
              role="alert"
              className="hp-alert-enter mt-5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:text-rose-200"
            >
              {error}
            </p>
          ) : null}

          <div className="mt-5">
            <TactileButton
              type="button"
              loading={busy}
              aria-busy={busy}
              leadingIcon={<Github className="h-4 w-4 shrink-0" aria-hidden="true" />}
              onClick={() => void handleSignIn()}
              disabled={busy || (mode === 'signup' && !ageVerified)}
              className="h-10 w-full rounded-lg bg-[var(--hp-accent)] px-4 text-[13.5px] font-medium text-[var(--hp-accent-fg)] hover:bg-[var(--hp-accent-hover)]"
            >
              <span>{label}</span>
            </TactileButton>
          </div>
        </div>

        <div className="hp-enter mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[var(--hp-text-muted)]" style={stagger(2)}>
          <Link
            href={mode === 'signin' ? '/signup' : '/login'}
            className="transition-colors hover:text-[var(--hp-text)]"
          >
            {mode === 'signin' ? 'Need an account?' : 'Already have an account?'}
          </Link>
          <span aria-hidden="true">·</span>
          <Link href="/dmca" className="transition-colors hover:text-[var(--hp-text)]">
            DMCA &amp; Copyright
          </Link>
        </div>

        {isDev ? (
          <div className="mt-6 w-full border-t border-[var(--hp-border)] pt-4">
            <button
              type="button"
              aria-expanded={devOpen}
              onClick={() => setDevOpen((prev) => !prev)}
              className="hp-press inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] px-3 py-2 text-xs font-medium text-[var(--hp-text-muted)] hover:text-[var(--hp-text)]"
            >
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Development sign-in</span>
            </button>
            <div className="hp-collapse" data-collapsed={!devOpen}>
              <div>
                <form onSubmit={handleDevLogin} className="mt-3 flex gap-2">
                  <label htmlFor="dev-login-input" className="sr-only">
                    Development username
                  </label>
                  <input
                    id="dev-login-input"
                    type="text"
                    value={devLogin}
                    onChange={(e) => setDevLogin(e.target.value)}
                    className="h-9 flex-1 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] px-3 font-mono text-xs text-[var(--hp-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-accent)]"
                    placeholder="dev-user"
                  />
                  <TactileButton
                    type="submit"
                    loading={devBusy}
                    className="h-9 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-elevated)] px-3 text-xs font-medium text-[var(--hp-text)]"
                  >
                    Sign in
                  </TactileButton>
                </form>
              </div>
            </div>
          </div>
        ) : null}
      </main>

      <footer className="relative z-10 py-5 text-center text-[11.5px] text-[var(--hp-text-muted)]">
        GitHub handles authorization · Apache-2.0
      </footer>
    </div>
  );
}
