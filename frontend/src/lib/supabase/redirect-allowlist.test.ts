import { describe, expect, it } from 'vitest';
import {
  buildSupabaseOAuthCallbackUrl,
  isAllowedRedirectOrigin,
  sanitizeNextPath,
} from './redirect-allowlist';

describe('Supabase OAuth Redirect Allowlist & Path Sanitizer', () => {
  it('allows production, Vercel preview, and local origins while rejecting untrusted origins', () => {
    expect(isAllowedRedirectOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedRedirectOrigin('http://127.0.0.1:3000')).toBe(true);
    expect(isAllowedRedirectOrigin('https://hopper-rho.vercel.app')).toBe(true);
    expect(
      isAllowedRedirectOrigin('https://hopper-abc123-johan-droids-projects.vercel.app')
    ).toBe(true);

    expect(isAllowedRedirectOrigin('https://evil.example.com')).toBe(false);
    expect(isAllowedRedirectOrigin('https://hopper-rho.vercel.app.evil.com')).toBe(false);
    expect(isAllowedRedirectOrigin('javascript:alert(1)')).toBe(false);
  });

  it('blocks open redirects in next/redirect parameters', () => {
    expect(sanitizeNextPath('/app/overview')).toBe('/app/overview');
    expect(sanitizeNextPath('/dashboard/feedback?tab=security')).toBe(
      '/dashboard/feedback?tab=security'
    );

    expect(sanitizeNextPath('//evil.com')).toBe('/app/overview');
    expect(sanitizeNextPath('https://evil.com')).toBe('/app/overview');
    expect(sanitizeNextPath('/\\evil.com')).toBe('/app/overview');
    expect(sanitizeNextPath('/app\r\nLocation: https://evil.com')).toBe('/app/overview');
  });

  it('builds safe OAuth callback URLs and fails closed for untrusted origins', () => {
    expect(buildSupabaseOAuthCallbackUrl('http://localhost:3000', '/app/repositories')).toBe(
      'http://localhost:3000/auth/callback?next=%2Fapp%2Frepositories'
    );
    expect(buildSupabaseOAuthCallbackUrl('https://evil.com', '//evil.com')).toBe(
      'https://hopper-rho.vercel.app/auth/callback?next=%2Fapp%2Foverview'
    );
  });
});
