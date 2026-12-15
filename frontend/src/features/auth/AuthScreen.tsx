'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { Github, Loader2, Moon, Sun } from 'lucide-react';
import { HopperBadge, HopperMark } from '../marketing/brand';
import { initiateGitHubOAuth } from './useSession';

const THEME_KEY = 'hopper_auth_theme';

type AuthTheme = 'light' | 'dark';

/** Only allow same-site relative redirect targets. */
function sanitizeRedirectPath(candidate: string | null): string {
  if (candidate && candidate.startsWith('/') && !candidate.startsWith('//')) {
    return candidate;
  }
  return '/app';
}

const COPY = {
  signin: {
    headlineLead: 'Sign in to ',
    headlineMark: 'Hopper.',
    sentence: 'One GitHub account, every failed run diagnosed the moment it goes red.',
    cta: 'Continue with GitHub',
    busyCta: 'Redirecting to GitHub',
    exchangingCta: 'Finishing sign-in…',
    successCta: 'Signed in',
    footnote: 'Identity authentication only (read:user, user:email). Repository access is granted separately via GitHub App installation.',
  },
  signup: {
    headlineLead: 'Create your ',
    headlineMark: 'Hopper account.',
    sentence: 'Connect GitHub once and every failed run comes back as a diagnosis, not a log.',
    cta: 'Continue with GitHub',
    busyCta: 'Redirecting to GitHub',
    exchangingCta: 'Finishing sign-up…',
    successCta: 'Signed in',
    footnote: 'Identity authentication only (read:user, user:email). Repository access is granted separately via GitHub App installation.',
  },
} as const;

type AuthPhase = 'idle' | 'redirecting' | 'exchanging' | 'success' | 'error';

const index = (value: number): CSSProperties =>
  ({ '--seq-index': value }) as unknown as CSSProperties;

/**
 * The gateway screen on the public brand surface: the action sits on paper
 * beside the handshake specimen panel. A toggle swaps the paper (white) theme
 * for forest black, revealing the new theme as a circle from the button where
 * the browser supports View Transitions, and switching instantly otherwise.
 */
export function AuthScreen({ mode }: { mode: 'signin' | 'signup' }) {
  const copy = COPY[mode];
  const [phase, setPhase] = useState<AuthPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<AuthTheme>('light');
  const redirectRef = useRef('/app');
  const toggleRef = useRef<HTMLButtonElement>(null);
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

  // Restore the chosen theme after mount so the server-rendered markup stays
  // identical for every visitor.
  useEffect(() => {
    try {
      if (localStorage.getItem(THEME_KEY) === 'dark') setTheme('dark');
    } catch {
      // Storage can be blocked; the default paper theme is fine.
    }
  }, []);

  const toggleTheme = () => {
    const next: AuthTheme = theme === 'light' ? 'dark' : 'light';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage can be blocked; the toggle still works for this visit.
    }
    const apply = () => setTheme(next);

    const doc = document as Document & {
      startViewTransition?: (update: () => void) => unknown;
    };
    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }

    const rect = toggleRef.current?.getBoundingClientRect();
    if (rect) {
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const radius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      );
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--lh-reveal-x', `${x}px`);
      rootStyle.setProperty('--lh-reveal-y', `${y}px`);
      rootStyle.setProperty('--lh-reveal-r', `${radius}px`);
    }
    doc.startViewTransition(() => {
      flushSync(apply);
    });
  };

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

  const isDark = theme === 'dark';

  return (
    <div
      className="hop-landing relative flex min-h-screen flex-col bg-lh-surface text-lh-on-surface antialiased"
      data-theme={theme}
      data-auth-state={phase}
    >
      <div aria-hidden="true" className="lh-grid pointer-events-none absolute inset-0" />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6 sm:py-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-[1.0625rem] font-semibold tracking-[-0.03em] whitespace-nowrap text-lh-on-surface"
        >
          <HopperBadge className="h-9 w-9 shrink-0" />
          Hopper
        </Link>
        <div className="flex items-center gap-2 sm:gap-4">
          <button
            ref={toggleRef}
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to white theme' : 'Switch to black theme'}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-[3px] border border-lh-rule/20 px-2 text-xs font-medium text-lh-on-surface-2 transition-colors duration-fast ease-standard hover:border-lh-rule/45 hover:text-lh-on-surface sm:px-3"
          >
            {isDark ? (
              <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{isDark ? 'White theme' : 'Black theme'}</span>
          </button>
          <Link
            href={mode === 'signin' ? '/signup' : '/login'}
            className="text-sm whitespace-nowrap text-lh-on-surface-2 underline decoration-lh-rule/30 underline-offset-4 transition-colors duration-fast hover:text-lh-on-surface hover:decoration-lh-rule"
          >
            {mode === 'signin' ? 'Need an account?' : 'Already have an account?'}
          </Link>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 px-4 pb-8 sm:px-6 sm:pb-12">
        <section className="grid w-full items-stretch gap-6 lg:min-h-[calc(100dvh-10rem)] lg:grid-cols-12 lg:gap-8">
          {/* The action: the only filled control on the screen. */}
          <div className="flex flex-col justify-center py-6 lg:col-span-7 lg:py-10">
            <h1
              className="seq-enter max-w-[16ch] text-[clamp(2.4rem,5.2vw,3.6rem)] leading-[1.02] font-semibold tracking-[-0.04em] text-balance break-words text-lh-on-surface"
              style={index(1)}
            >
              {copy.headlineLead}
              <span className="lh-highlight">{copy.headlineMark}</span>
            </h1>
            <p
              className="seq-enter mt-6 max-w-[44ch] text-lg leading-relaxed text-lh-on-surface-2"
              style={index(2)}
            >
              {copy.sentence}
            </p>

            <button
              type="button"
              onClick={handleSignIn}
              disabled={busy}
              aria-busy={busy}
              className="seq-enter lh-btn lh-btn-primary mt-8 w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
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
                className="notice-enter mt-5 max-w-[42ch] rounded-[3px] border border-lh-alert/40 bg-lh-alert/10 px-4 py-3 text-sm text-lh-alert"
              >
                {error}
              </p>
            )}

            <p
              className="seq-enter mt-6 max-w-[44ch] text-xs leading-relaxed text-lh-on-surface-3"
              style={index(4)}
            >
              {copy.footnote}
            </p>
            <p className="mt-3 text-xs text-lh-on-surface-3">
              Hopper CI/CD failure diagnosis, Apache-2.0.
            </p>
          </div>

          {/* The handshake specimen: one dark plate in both themes. */}
          <div
            className="seq-enter lh-panel relative flex flex-col overflow-hidden p-6 sm:p-8 lg:col-span-5"
            style={index(2)}
          >
            <div aria-hidden="true" className="lh-grid-dark pointer-events-none absolute inset-0" />
            <p className="lh-meta-dark relative">One handshake</p>
            <div className="relative flex flex-1 items-center justify-center py-6">
              <HopperMark
                variant="dark"
                aria-hidden="true"
                className="pixelated h-auto w-full max-w-[15rem] sm:max-w-[17rem]"
              />
            </div>

            <div className="relative border-t border-lh-on-panel/15 pt-6">
              <dl>
                <dt className="text-sm font-medium text-lh-on-panel">What you grant</dt>
                <dd className="mt-3 flex flex-wrap gap-2">
                  <code className="border border-lh-lime/40 bg-lh-lime/10 px-2 py-1 font-mono text-xs text-lh-lime">
                    read:user
                  </code>
                  <code className="border border-lh-lime/40 bg-lh-lime/10 px-2 py-1 font-mono text-xs text-lh-lime">
                    user:email
                  </code>
                </dd>
                <dd className="mt-4 max-w-[38ch] text-sm leading-relaxed text-lh-on-panel-2">
                  Your account identity and email. Nothing reads your code.
                </dd>
              </dl>

              <dl className="mt-6 border-t border-lh-on-panel/15 pt-6">
                <dt className="text-sm font-medium text-lh-on-panel">What stays private</dt>
                <dd className="mt-3 max-w-[38ch] text-sm leading-relaxed text-lh-on-panel-2">
                  Repositories come from the GitHub App you install later, per repository.
                  Revoke access any time.
                </dd>
              </dl>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
