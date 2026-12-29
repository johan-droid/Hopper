'use client';

import { create } from 'zustand';
import { ROUTES } from '../../../lib/routes';
import { sanitizeRedirectPath } from '../useSession';
import type { AuthModalMode, AuthModalState } from '../types/auth';

interface AuthModalStore {
  open: boolean;
  mode: AuthModalMode;
  destination: string;
  state: AuthModalState;
  error: string | null;
  openerEl: HTMLElement | null;
  openModal: (options?: {
    mode?: AuthModalMode;
    destination?: string | null;
    error?: string | null;
    openerEl?: HTMLElement | null;
  }) => void;
  closeModal: () => void;
  setRedirecting: () => void;
  setError: (message: string) => void;
  clearError: () => void;
}

export const useAuthModalStore = create<AuthModalStore>((set, get) => ({
  open: false,
  mode: 'signin',
  destination: ROUTES.overview,
  state: 'idle',
  error: null,
  openerEl: null,

  openModal: (options = {}) => {
    const current = get();
    // Prevent duplicate modal state resets if already open without a new error.
    if (current.open && !options.error) return;

    const activeEl =
      options.openerEl ??
      (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);

    set({
      open: true,
      mode: options.mode ?? 'signin',
      destination: sanitizeRedirectPath(options.destination),
      state: options.error ? 'error' : 'idle',
      error: options.error ?? null,
      openerEl: activeEl,
    });
  },

  closeModal: () => {
    set({
      open: false,
      state: 'idle',
      error: null,
    });
  },

  setRedirecting: () => set({ state: 'redirecting', error: null }),

  setError: (message) => set({ state: 'error', error: message }),

  clearError: () => set({ state: 'idle', error: null }),
}));

export function useAuthModal() {
  return useAuthModalStore();
}
