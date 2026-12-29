import React, { useState, useEffect } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import {
  completeCookieSession,
  initiateGitHubOAuth,
  retrySignOut,
  sanitizeRedirectPath,
  useSession,
  useSessionStore,
} from './useSession';
import { describeAuthError, describeOAuthCallbackError } from './auth-errors';
import { ROUTES } from '../../lib/routes';
import { GithubIcon } from '../../components/ui/primitives';
import { TactileButton } from '../../components/ui/MotionPrimitives';
import { HopperBadge } from '../marketing/brand';
import { ThemeToggle } from '../marketing/ThemeToggle';
import { AccessSummary } from './components/AccessSummary';

export const LoginPage: React.FC = () => {
  const { isAuthenticated } = useSession();
  const pendingSignOutRetry = useSessionStore((state) => state.pendingSignOutRetry);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [busy, setBusy] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const [authStep, setAuthStep] = useState<'idle' | 'redirecting' | 'exchanging' | 'success'>('idle');
  const [error, setError] = useState<string | null>(null);

  const rawFrom = (location.state as { from?: string } | null)?.from;
  const from = sanitizeRedirectPath(rawFrom);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    const state = params.get('state');
    const oauthError = params.get('error');
    const oauthErrorDescription = params.get('error_description');

    if (oauthError) {
      setBusy(false);
      setAuthStep('idle');
      setError(describeOAuthCallbackError(oauthError, oauthErrorDescription));
      return;
    }

    if (code) {
      setBusy(true);
      setAuthStep('exchanging');
      setError(null);
      const callbackUrl = `/api/auth/github/callback?code=${encodeURIComponent(code)}${
        state ? `&state=${encodeURIComponent(state)}` : ''
      }`;

      fetch(callbackUrl, {
        headers: { Accept: 'application/json' },
      })
        .then(async (res) => {
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(
              describeAuthError({
                status: res.status,
                code: errData.error?.code,
                message: errData.error?.message || errData.message,
              })
            );
          }
          return res.json();
        })
        .then(async (data) => {
          if (!data?.success) {
            throw new Error('GitHub authorization did not establish a session.');
          }
          setAuthStep('success');
          const session = await completeCookieSession();
          if (!session) {
            throw new Error('Session cookie could not be verified.');
          }
          navigate(from, { replace: true });
        })
        .catch((err) => {
          setBusy(false);
          setAuthStep('idle');
          setError(err.message || 'Failed to exchange GitHub authorization code.');
        });
    }
  }, [location.search, navigate, from]);

  if (isAuthenticated && authStep !== 'exchanging') {
    return <Navigate to={from} replace />;
  }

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

  const handleGitHubOAuth = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    setAuthStep('redirecting');
    try {
      await initiateGitHubOAuth(from);
    } catch (caught) {
      setBusy(false);
      setAuthStep('idle');
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not connect to GitHub OAuth. Please try again.'
      );
    }
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-clip bg-[var(--hp-bg)] text-[var(--hp-text)] antialiased">
      <div aria-hidden="true" className="hp-auth-dots pointer-events-none absolute inset-0 opacity-60" />

      <header className="relative z-10 mx-auto flex w-full max-w-[1160px] items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Link
          to={ROUTES.landing}
          className="hp-press inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] font-medium text-[var(--hp-text-secondary)] hover:bg-[var(--hp-elevated)] hover:text-[var(--hp-text)] whitespace-nowrap"
          aria-label="Hopper Home"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Back to Hopper</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[400px] flex-1 flex-col items-center justify-center px-5 py-10 sm:px-6">
        <div className="flex flex-col items-center text-center">
          <div className="inline-flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)]">
              <HopperBadge className="h-6 w-6" />
            </span>
            <span className="text-[13px] font-semibold tracking-[0.06em] uppercase text-[var(--hp-text-secondary)]">
              Hopper
            </span>
          </div>

          <h1 className="mt-6 text-[26px] font-semibold tracking-[-0.03em] leading-[1.15] text-[var(--hp-text)]">
            Welcome to Hopper
          </h1>

          <p className="mt-2 max-w-[40ch] text-balance text-[14px] leading-[1.55] text-[var(--hp-text-secondary)]">
            Understand your CI failures. Fix what matters.
          </p>
        </div>

        <div className="mt-7 w-full rounded-xl border border-[var(--hp-border)] bg-[var(--hp-surface)] p-6 shadow-sm">
          <AccessSummary />

          {pendingSignOutRetry ? (
            <div
              className="hp-alert-enter mt-5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200"
              role="status"
              aria-live="polite"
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
                Retry Sign Out
              </TactileButton>
            </div>
          ) : null}

          {error ? (
            <div
              className="hp-alert-enter mt-5 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:text-rose-200"
              role="alert"
              aria-live="assertive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          {authStep === 'exchanging' ? (
            <div
              className="mt-5 flex items-center justify-center gap-2.5 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-bg)] p-3 text-xs text-[var(--hp-text-secondary)]"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="h-4 w-4 motion-safe:animate-spin text-[var(--hp-accent)]" />
              <span>Completing sign-in…</span>
            </div>
          ) : null}

          {authStep === 'success' ? (
            <div
              className="mt-5 flex items-center justify-center gap-2.5 rounded-lg border border-[var(--hp-accent-border)] bg-[var(--hp-accent-soft)] p-3 text-xs text-[var(--hp-accent)]"
              role="status"
              aria-live="polite"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Signed in. Entering Hopper…</span>
            </div>
          ) : null}

          <div className="mt-5">
            <TactileButton
              type="button"
              loading={busy || authStep === 'redirecting'}
              leadingIcon={<GithubIcon className="h-4 w-4 shrink-0" />}
              disabled={
                busy ||
                authStep === 'redirecting' ||
                authStep === 'exchanging' ||
                authStep === 'success'
              }
              onClick={() => void handleGitHubOAuth()}
              aria-label="Sign in with GitHub"
              className="h-10 w-full rounded-lg bg-[var(--hp-accent)] px-4 text-[13.5px] font-medium text-[var(--hp-accent-fg)] hover:bg-[var(--hp-accent-hover)]"
            >
              <span>
                {authStep === 'redirecting'
                  ? 'Redirecting to GitHub…'
                  : authStep === 'exchanging'
                    ? 'Completing sign-in…'
                    : 'Sign in with GitHub'}
              </span>
            </TactileButton>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[var(--hp-text-muted)]">
          <Link to="/dmca" className="transition-colors hover:text-[var(--hp-text)]">
            DMCA &amp; Copyright
          </Link>
        </div>
      </main>

      <footer className="relative z-10 py-5 text-center text-[11.5px] text-[var(--hp-text-muted)]">
        GitHub handles authorization · Apache-2.0
      </footer>
    </div>
  );
};

export default LoginPage;
