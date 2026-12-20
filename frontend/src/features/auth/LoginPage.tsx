import React, { useState, useEffect } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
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
import { AuthPipelinePreview } from './AuthPipelinePreview';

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

  // Catch OAuth codes, errors, or cancellations in query params. A raw
  // `?token=` is not accepted: the callback sets an HttpOnly cookie.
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
    <div className="grid min-h-screen w-full grid-cols-1 overflow-x-clip bg-[var(--hp-bg)] text-[var(--hp-text)] antialiased lg:grid-cols-12">
      {/* LEFT STAGE */}
      <div className="flex min-h-screen flex-col justify-between bg-[var(--hp-bg)] px-5 py-6 sm:px-8 lg:col-span-5 lg:border-r lg:border-[var(--hp-border)] lg:px-10">
        <header className="flex items-center justify-between gap-3">
          <Link
            to={ROUTES.landing}
            className="hp-press inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--hp-text-secondary)] hover:bg-[var(--hp-elevated)] hover:text-[var(--hp-text)] whitespace-nowrap"
            aria-label="Hopper Home"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Back to Hopper</span>
          </Link>
          <ThemeToggle />
        </header>

        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <div className="hp-enter" style={{ '--stagger': 0 } as React.CSSProperties}>
            <span className="inline-flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border border-[var(--hp-border)] bg-[var(--hp-surface)] shadow-sm">
              <HopperBadge className="h-9 w-9" />
            </span>
          </div>

          <h1
            className="hp-enter mt-5 text-3xl font-semibold tracking-[-0.03em] text-[var(--hp-text)]"
            style={{ '--stagger': 1 } as React.CSSProperties}
          >
            Welcome to Hopper
          </h1>

          <p
            className="hp-enter mt-2 text-sm leading-relaxed text-[var(--hp-text-secondary)]"
            style={{ '--stagger': 2 } as React.CSSProperties}
          >
            Diagnose red CI builds in seconds.
          </p>

          {pendingSignOutRetry ? (
            <div
              className="hp-alert-enter mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-800 dark:text-amber-200"
              role="status"
              aria-live="polite"
            >
              <p className="font-semibold">Finish signing out</p>
              <p className="mt-1">
                Your local session is cleared. Hopper could not confirm that the server session was
                revoked, so it may still be active until it expires.
              </p>
              <TactileButton
                type="button"
                loading={retryBusy}
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleRetrySignOut()}
                className="mt-3 h-8 rounded-lg border border-amber-500/40 bg-[var(--hp-surface)] px-3 text-xs font-medium text-[var(--hp-text)] hover:border-amber-500/60"
              >
                Retry Sign Out
              </TactileButton>
            </div>
          ) : null}

          {error ? (
            <div
              className="hp-alert-enter mt-6 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs leading-relaxed text-rose-700 dark:text-rose-200"
              role="alert"
              aria-live="assertive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          {authStep === 'exchanging' ? (
            <div
              className="mt-6 flex items-center justify-center gap-2.5 rounded-xl border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3 text-xs text-[var(--hp-text-secondary)]"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="h-4 w-4 motion-safe:animate-spin text-[var(--hp-accent)]" />
              <span>Completing GitHub authentication…</span>
            </div>
          ) : null}

          {authStep === 'success' ? (
            <div
              className="mt-6 flex items-center justify-center gap-2.5 rounded-xl border border-[var(--hp-accent-border)] bg-[var(--hp-accent-soft)] p-3 text-xs text-[var(--hp-accent)]"
              role="status"
              aria-live="polite"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Authentication successful. Entering Hopper…</span>
            </div>
          ) : null}

          <div className="hp-enter mt-6" style={{ '--stagger': 3 } as React.CSSProperties}>
            <TactileButton
              type="button"
              loading={busy || authStep === 'redirecting'}
              leadingIcon={<GithubIcon className="h-5 w-5 shrink-0" />}
              disabled={
                busy ||
                authStep === 'redirecting' ||
                authStep === 'exchanging' ||
                authStep === 'success'
              }
              onClick={() => void handleGitHubOAuth()}
              aria-label="Continue with GitHub"
              className="group h-11 w-full rounded-xl bg-[var(--hp-accent)] px-5 text-sm font-semibold text-[var(--hp-accent-fg)] hover:bg-[var(--hp-accent-hover)]"
            >
              <span>
                {authStep === 'redirecting'
                  ? 'Redirecting to GitHub…'
                  : authStep === 'exchanging'
                    ? 'Authenticating…'
                    : 'Continue with GitHub'}
              </span>
              {!busy && authStep === 'idle' ? (
                <ArrowRight
                  className="h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              ) : null}
            </TactileButton>
          </div>

          <div
            className="hp-enter mt-6 rounded-xl border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3.5 text-xs leading-relaxed text-[var(--hp-text-secondary)]"
            style={{ '--stagger': 4 } as React.CSSProperties}
          >
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--hp-accent)]" />
              <div>
                <span className="font-medium text-[var(--hp-text)]">Identity Only:</span> Hopper
                requests read-only profile information (
                <code className="font-mono text-[11px] text-[var(--hp-text)]">read:user</code>,{' '}
                <code className="font-mono text-[11px] text-[var(--hp-text)]">user:email</code>).
                Repository permissions are managed separately via the Hopper GitHub App. Not
                intended for children under 13; by continuing, you confirm you are 13+.
              </div>
            </div>
          </div>
        </main>

        <footer className="text-center text-xs text-[var(--hp-text-muted)] lg:text-left">
          Hopper CI/CD Failure Diagnosis Engine (Apache-2.0)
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
};

export default LoginPage;
