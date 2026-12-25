import { useEffect, useState } from 'react';

export const DEFAULT_SEARCH_DEBOUNCE_MS = 180;

/**
 * Returns a debounced copy of `value` after `delayMs` of inactivity.
 * Keeps typed input controls responsive while deferring expensive filtering
 * or URL/API synchronization.
 */
export function useDebouncedValue<T>(value: T, delayMs = DEFAULT_SEARCH_DEBOUNCE_MS): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
