'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Github, RefreshCw, Terminal } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { HopperBadge } from '../marketing/brand';
import { ThemeToggle } from '../marketing/ThemeToggle';
import { TactileButton } from '../../components/ui/MotionPrimitives';
import {
  initiateGitHubOAuth,
  retrySignOut,
  signInWithDevAccount,
  useSessionStore,
} from './useSession';
import { describeAuthError, describeOAuthCallbackError } from './auth-errors';
import { useResolvedTheme } from '../../lib/theme';
import { AuthPipelinePreview } from './AuthPipelinePreview';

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
    sentence: 'Diagnose red CI builds in seconds.',
    cta: 'Continue with GitHub',
    busyCta: 'Redirecting to GitHub…',
    exchangingCta: 'Finishing sign-in…',
    successCta: 'Signed in',
    footnote:
      'Identity authentication only (read:user, user:email). Repository access is granted separately via GitHub App installation.',
  },
  signup: {
    headline: 'Create your Hopper account.',
    sentence: 'Diagnose red CI builds in seconds.',
    cta: 'Continue with GitHub',
    busyCta: 'Redirecting to GitHub…',
    exchangingCta: 'Finishing sign-up…',
    successCta: 'Signed in',
    footnote:
      'Identity authentication only (read:user, user:email). Repository access is granted separately via GitHub App installation. This product is not intended for children under 13. By signing up, you confirm you are 13+.',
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
      await initiateGitHubOAuth(redirectRef.current);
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
      className="grid min-h-screen w-full grid-cols-1 overflow-x-clip bg-[var(--hp-bg)] text-[var(--hp-text)] antialiased lg:grid-cols-12"
      data-theme={resolvedTheme}
      data-auth-state={phase}
    >
      {/* LEFT STAGE */}
      <div className="flex min-h-screen flex-col justify-between bg-[var(--hp-bg)] px-5 py-6 sm:px-8 lg:col-span-5 lg:border-r lg:border-[var(--hp-border)] lg:px-10">
        {/* Top bar */}
        <header className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="hp-press inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--hp-text-secondary)] hover:bg-[var(--hp-elevated)] hover:text-[var(--hp-text)] whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Back to Hopper</span>
          </Link>
          <ThemeToggle />
        </header>

        {/* Center Auth Form */}
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <div className="hp-enter" style={stagger(0)}>
            <span className="inline-flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border border-[var(--hp-border)] bg-[var(--hp-surface)] shadow-sm">
              <HopperBadge className="h-9 w-9" />
            </span>
          </div>

          <h1
            className="hp-enter mt-5 text-3xl font-semibold tracking-[-0.03em] text-[var(--hp-text)]"
            style={stagger(1)}
          >
            {copy.headline}
          </h1>

          <p
            className="hp-enter mt-2 text-sm leading-relaxed text-[var(--hp-text-secondary)]"
            style={stagger(2)}
          >
            {copy.sentence}
          </p>

          {mode === 'signup' ? (
            <div className="hp-enter mt-5" style={stagger(2)}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] px-3 py-2.5 text-xs text-[var(--hp-text-secondary)]">
                <input
                  type="checkbox"
                  checked={ageVerified}
                  onChange={(e) => setAgeVerified(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--hp-border-strong)] accent-[var(--hp-accent)]"
                />
                <span>I am 13 years of age or older</span>
              </label>
            </div>
          ) : null}

          {pendingSignOutRetry ? (
            <div
              role="status"
              aria-live="polite"
              className="hp-alert-enter mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
            >
              <p className="font-semibold">Finish signing out</p>
              <p className="mt-1 text-xs leading-relaxed">
                Your local session is cleared. Hopper could not confirm that the server session was
                revoked.
              </p>
              <TactileButton
                type="button"
                loading={retryBusy}
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleRetrySignOut()}
                className="mt-3 h-8 rounded-lg border border-amber-500/40 bg-[var(--hp-surface)] px-3 text-xs font-medium text-[var(--hp-text)] hover:border-amber-500/60"
              >
                {retryBusy ? 'Retrying…' : 'Retry Sign Out'}
              </TactileButton>
            </div>
          ) : null}

          {error ? (
            <p
              key={error}
              role="alert"
              className="hp-alert-enter mt-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-700 dark:text-rose-200"
            >
              {error}
            </p>
          ) : null}

          <div className="hp-enter mt-6" style={stagger(3)}>
            <TactileButton
              type="button"
              loading={busy}
              aria-busy={busy}
              leadingIcon={<Github className="h-4 w-4 shrink-0" aria-hidden="true" />}
              onClick={() => void handleSignIn()}
              disabled={busy || (mode === 'signup' && !ageVerified)}
              className="group h-11 w-full rounded-xl bg-[var(--hp-accent)] px-5 text-sm font-semibold text-[var(--hp-accent-fg)] hover:bg-[var(--hp-accent-hover)]"
            >
              <span>{label}</span>
              {!busy ? (
                <ArrowRight
                  className="h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              ) : null}
            </TactileButton>
          </div>

          <div
            className="hp-enter mt-6 border-t border-[var(--hp-border)] pt-5 text-center"
            style={stagger(4)}
          >
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--hp-text-muted)]">
              — Zero setup required to test —
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
              Your personal workspace provisions automatically on first sign-in.
            </p>
            <p className="mt-3 text-xs leading-relaxed text-[var(--hp-text-muted)]">
              {copy.footnote}
            </p>
          </div>

          <div className="hp-enter mt-5 text-center" style={stagger(4)}>
            <Link
              href={mode === 'signin' ? '/signup' : '/login'}
              className="text-xs font-medium text-[var(--hp-text-secondary)] underline decoration-[var(--hp-border-strong)] underline-offset-4 transition-colors hover:text-[var(--hp-text)]"
            >
              {mode === 'signin' ? 'Need an account?' : 'Already have an account?'}
            </Link>
          </div>

          {isDev ? (
            <div className="mt-6 border-t border-[var(--hp-border)] pt-4">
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

        <footer className="text-center text-xs text-[var(--hp-text-muted)] lg:text-left">
          Hopper CI/CD failure diagnosis · Apache-2.0
        </footer>
      </div>

      {/* RIGHT STAGE (Desktop) */}
      <aside
        aria-label="Hopper pipeline overview"
        className="relative hidden overflow-hidden bg-[var(--hp-surface)] px-10 py-12 lg:col-span-7 lg:flex lg:items-center lg:justify-center"
      >
        <div aria-hidden="true" className="hp-auth-dots pointer-events-none absolute inset-0" />
        <AuthPipelinePreview />
      </aside>
    </div>
  );
}
