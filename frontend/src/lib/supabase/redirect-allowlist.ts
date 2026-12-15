/**
 * Strict OAuth Redirect Allowlist & Origin Validation for Production, Preview, and Local Dev.
 * Prevents open-redirect and prefix-match attacks during Supabase PKCE GitHub OAuth flows.
 */

const EXACT_ALLOWED_ORIGINS = new Set<string>([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'https://hopper-rho.vercel.app',
  'https://hopper-johan-droids-projects.vercel.app',
  'https://hopper-git-main-johan-droids-projects.vercel.app',
]);

const VERCEL_PREVIEW_ORIGIN_REGEX = /^https:\/\/hopper-[a-z0-9-]+-johan-droids-projects\.vercel\.app$/i;

export function getConfiguredSiteOrigins(): string[] {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.SITE_URL,
  ].filter((v): v is string => Boolean(v && v.trim()));

  const valid: string[] = [];
  for (const raw of candidates) {
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        valid.push(parsed.origin);
      }
    } catch {
      // Ignore malformed env origin
    }
  }
  return valid;
}

export function isAllowedRedirectOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (EXACT_ALLOWED_ORIGINS.has(parsed.origin)) return true;
    if (VERCEL_PREVIEW_ORIGIN_REGEX.test(parsed.origin)) return true;
    return getConfiguredSiteOrigins().includes(parsed.origin);
  } catch {
    return false;
  }
}

export function sanitizeNextPath(candidate?: string | null): string {
  if (!candidate || typeof candidate !== 'string') {
    return '/app/overview';
  }
  const trimmed = candidate.trim();
  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    !trimmed.startsWith('/\\') &&
    !trimmed.includes(':') &&
    !trimmed.includes('\n') &&
    !trimmed.includes('\r')
  ) {
    return trimmed;
  }
  return '/app/overview';
}

export function buildSupabaseOAuthCallbackUrl(origin: string, nextPath?: string | null): string {
  const safeOrigin = isAllowedRedirectOrigin(origin)
    ? new URL(origin).origin
    : 'https://hopper-rho.vercel.app';
  const safeNext = sanitizeNextPath(nextPath);
  return `${safeOrigin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
}
