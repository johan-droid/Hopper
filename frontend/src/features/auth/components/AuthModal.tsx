'use client';

import { useEffect, useId, useRef } from 'react';
import { ROUTES } from '../../../lib/routes';
import { useAuthModalStore } from '../hooks/useAuthModal';
import { AuthHeader } from './AuthHeader';
import { AccessDisclosure } from './AccessDisclosure';
import { AuthStatus } from './AuthStatus';
import { GitHubAuthButton } from './GitHubAuthButton';
import '../styles/auth-modal.css';

/**
 * Shared authentication gateway rendered via native <dialog> (`showModal()`).
 * Provides top-layer rendering, inert background, Escape dismissal, focus
 * containment/restoration, backdrop blur with solid fallback, and source-verified
 * GitHub permission disclosures before redirecting into the existing OAuth flow.
 */
export function AuthModal() {
  const {
    open,
    mode,
    destination,
    state,
    error,
    openerEl,
    closeModal,
    setRedirecting,
    setError,
  } = useAuthModalStore();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const redirecting = state === 'redirecting';

  // Synchronize React `open` state with native <dialog>.showModal() / .close().
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Progressive light-dismiss fallback for browsers without <dialog closedby="any">.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event) && dialog.open && !redirecting) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [redirecting]);

  const handleCloseEvent = () => {
    const trigger = openerEl;
    closeModal();
    if (trigger && typeof trigger.focus === 'function') {
      requestAnimationFrame(() => trigger.focus());
    }
  };

  const handleCancelEvent = (event: React.SyntheticEvent<HTMLDialogElement>) => {
    if (redirecting) {
      event.preventDefault();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: redirecting ? 'none' : 'any' } as Record<string, string>)}
      aria-labelledby={open ? titleId : undefined}
      aria-describedby={open ? descriptionId : undefined}
      onClose={handleCloseEvent}
      onCancel={handleCancelEvent}
      className="hp-auth-dialog"
      data-auth-modal-state={state}
    >
      {open ? (
        <div className="hp-auth-dialog-surface">
          <AuthHeader
            mode={mode}
            titleId={titleId}
            descriptionId={descriptionId}
            onClose={() => dialogRef.current?.close()}
            disabled={redirecting}
          />

          <div
            tabIndex={0}
            role="region"
            aria-label="GitHub access disclosures"
            className="hp-auth-dialog-scroll flex-1 space-y-4 px-5 py-4 sm:px-6"
          >
            <AuthStatus state={state} error={error} />
            <AccessDisclosure />
          </div>

          <div className="space-y-3 border-t border-hairline bg-raised px-5 pt-4 pb-5 sm:px-6">
            <GitHubAuthButton
              state={state}
              destination={destination}
              onStart={setRedirecting}
              onError={setError}
            />

            <p className="text-center text-[11.5px] leading-[1.45] text-ink-muted">
              GitHub displays the actual authorization prompt and controls your decision. First-time sign-ins create a personal workspace automatically.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11.5px] text-ink-muted">
              <a
                href="/dmca"
                className="transition-colors hover:text-ink"
              >
                DMCA &amp; Copyright
              </a>
              <span aria-hidden="true">·</span>
              <a
                href={ROUTES.feedback}
                className="transition-colors hover:text-ink"
              >
                Feedback &amp; Support
              </a>
              <span aria-hidden="true">·</span>
              <span>Not for users under 13</span>
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
