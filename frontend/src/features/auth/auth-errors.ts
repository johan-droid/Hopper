export interface AuthErrorInput {
  status?: number;
  code?: string;
  message?: string;
}

/**
 * Turns OAuth and identity-link failures into concise recovery guidance.
 * Raw server error strings are never shown as the primary message.
 */
export function describeAuthError(input: AuthErrorInput): string {
  const code = (input.code ?? '').toUpperCase();
  const message = input.message ?? '';

  if (
    code === 'ACCOUNT_IDENTITY_CONFLICT' ||
    code === 'GITHUB_ACCOUNT_IDENTITY_CONFLICT' ||
    (input.status === 409 && /identity|already linked|conflict/i.test(message))
  ) {
    return 'This GitHub account is already linked to a different Hopper account. Sign out and sign in with the original account, or contact support to unlink it before retrying.';
  }
  if (code === 'ACCOUNT_LINK_UNVERIFIED_EMAIL') {
    return 'GitHub did not return a verified email address, so Hopper could not safely link this account. Verify your email on GitHub and sign in again with GitHub.';
  }
  if (code === 'ACCESS_DENIED' || code === 'access_denied') {
    return 'GitHub authorization was cancelled. Click "Continue with GitHub" to retry.';
  }
  if (code === 'INVALID_STATE' || code === 'OAUTH_STATE_MISMATCH') {
    return 'The GitHub sign-in link expired or was opened in another tab. Return to the sign-in page and try again.';
  }
  if (code === 'SESSION_REVOCATION_UNAVAILABLE') {
    return 'Local sign-out is complete, but Hopper could not confirm server-side session revocation. Retry sign out to finish revoking the server session.';
  }
  if (input.status === 429) {
    return 'Too many sign-in attempts. Wait a moment before trying again.';
  }
  if (input.status === 503) {
    return 'GitHub sign-in is temporarily unavailable. Wait a moment and retry.';
  }
  if (input.status === 401) {
    return 'GitHub authorization could not establish a session. Please sign in again.';
  }
  if (message && message.length <= 200) {
    return message;
  }
  return 'GitHub authorization failed. Please retry.';
}

export function describeOAuthCallbackError(
  oauthError: string,
  errorDescription?: string | null
): string {
  return describeAuthError({
    code: oauthError,
    message: errorDescription ?? undefined,
  });
}
