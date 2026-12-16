import { useEffect, useState } from 'react';
import { useUiStore, type ThemePreference } from '../store/useAppStore';

export type ResolvedTheme = 'light' | 'dark';

export const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; description: string }> = [
  { value: 'light', label: 'Light', description: 'Warm paper surface' },
  { value: 'dark', label: 'Dark', description: 'Forest ink surface' },
  { value: 'system', label: 'System', description: 'Follow OS appearance' },
];

export function resolveTheme(theme: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (theme === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return theme;
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Returns the active resolved appearance (`light` | `dark`) for the canonical
 * `useUiStore` theme preference, updating live when OS appearance changes in
 * `system` mode.
 */
export function useResolvedTheme(): ResolvedTheme {
  const theme = useUiStore((state) => state.theme);
  const [prefersDark, setPrefersDark] = useState<boolean>(getSystemPrefersDark);
  // SSR has no OS preference and resolves to dark. Hold that same value for the
  // first client render so theme-dependent attributes and labels hydrate
  // identically; resolve the real preference once mounted.
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setPrefersDark(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return mounted ? resolveTheme(theme, prefersDark) : 'dark';
}
