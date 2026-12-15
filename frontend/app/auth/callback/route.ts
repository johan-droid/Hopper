import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '../../../src/lib/supabase/server';
import {
  isAllowedRedirectOrigin,
  sanitizeNextPath,
} from '../../../src/lib/supabase/redirect-allowlist';

function resolveBackendOrigin(requestOrigin: string): string {
  const configured =
    process.env.NEXT_PUBLIC_API_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    process.env.API_URL;
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/$/, '');
  }
  return requestOrigin;
}

/**
 * SSR PKCE OAuth Callback Route (`GET /auth/callback`).
 * Exchanges Supabase authorization `code` for an HttpOnly SSR session via `@supabase/ssr`,
 * associates/links the Hopper user profile via `/api/auth/supabase/sync`, and redirects
 * strictly to an allowlisted internal path without ever placing tokens in the URL.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const safeOrigin = isAllowedRedirectOrigin(origin) ? origin : 'https://hopper-rho.vercel.app';
  const nextPath = sanitizeNextPath(searchParams.get('next') ?? searchParams.get('redirect'));

  const oauthError = searchParams.get('error');
  if (oauthError) {
    const desc = searchParams.get('error_description') || '';
    const loginErrUrl = new URL('/login', safeOrigin);
    loginErrUrl.searchParams.set('error', oauthError);
    if (desc) loginErrUrl.searchParams.set('error_description', desc.slice(0, 200));
    return NextResponse.redirect(loginErrUrl);
  }

  const code = searchParams.get('code');
  if (!code) {
    const missingCodeUrl = new URL('/login', safeOrigin);
    missingCodeUrl.searchParams.set('error', 'missing_code');
    missingCodeUrl.searchParams.set('error_description', 'Missing OAuth authorization code.');
    return NextResponse.redirect(missingCodeUrl);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    const unconfiguredUrl = new URL('/login', safeOrigin);
    unconfiguredUrl.searchParams.set('error', 'supabase_unconfigured');
    unconfiguredUrl.searchParams.set(
      'error_description',
      'Supabase Auth is not configured on this environment.'
    );
    return NextResponse.redirect(unconfiguredUrl);
  }

  const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError || !data.session) {
    const failUrl = new URL('/login', safeOrigin);
    failUrl.searchParams.set('error', 'oauth_exchange_failed');
    failUrl.searchParams.set(
      'error_description',
      exchangeError?.message?.slice(0, 200) || 'Unable to verify GitHub OAuth session.'
    );
    return NextResponse.redirect(failUrl);
  }

  // Associate/link Hopper profile + default personal workspace via verified Supabase JWT
  const backendOrigin = resolveBackendOrigin(safeOrigin);
  try {
    const syncRes = await fetch(`${backendOrigin}/api/auth/supabase/sync`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        'Content-Type': 'application/json',
      },
    });
    if (syncRes.status === 409) {
      await supabase.auth.signOut().catch(() => undefined);
      const conflictUrl = new URL('/login', safeOrigin);
      conflictUrl.searchParams.set('error', 'account_link_required');
      conflictUrl.searchParams.set(
        'error_description',
        'Existing account uses an unverified email and cannot be merged automatically.'
      );
      return NextResponse.redirect(conflictUrl);
    }
  } catch {
    // Client bootstrap retries /api/auth/supabase/sync if SSR-to-backend hop is unreachable
  }

  return NextResponse.redirect(new URL(nextPath, safeOrigin));
}
