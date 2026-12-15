import { createClient } from '@supabase/supabase-js';
import { createBrowserClient } from '@supabase/ssr';

const getEnvVar = (key: string): string => {
  if (typeof process !== 'undefined' && process.env && process.env[key]) {
    return process.env[key] as string;
  }
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env && (import.meta as any).env[key]) {
      return (import.meta as any).env[key] as string;
    }
  } catch {
    // Ignore in non-Vite environments
  }
  return '';
};

// Static member access on purpose: Next/Turbopack only inlines NEXT_PUBLIC_*
// when it sees `process.env.NEXT_PUBLIC_X` literally.
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || getEnvVar('VITE_SUPABASE_URL');

const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  getEnvVar('VITE_SUPABASE_ANON_KEY') ||
  getEnvVar('VITE_SUPABASE_PUBLISHABLE_KEY');

/**
 * Supabase is configured only when both public values are present.
 */
export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  !supabaseUrl.includes('your-project') &&
  !supabaseUrl.includes('unconfigured') &&
  !supabaseAnonKey.includes('your-anon-key') &&
  !supabaseAnonKey.includes('unconfigured')
);

// Polyfill WebSocket constructor for Node <22 test environments (such as CI Vitest runners)
if (typeof globalThis !== 'undefined' && typeof (globalThis as any).WebSocket === 'undefined') {
  class NodeTestWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSING = 2;
    readonly CLOSED = 3;
    readyState = 3;
    addEventListener() {}
    removeEventListener() {}
    send() {}
    close() {}
  }
  (globalThis as any).WebSocket = NodeTestWebSocket;
}

export const supabase =
  typeof window !== 'undefined' && isSupabaseConfigured
    ? createBrowserClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          flowType: 'pkce',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : createClient(
        supabaseUrl || 'https://unconfigured.supabase.co',
        supabaseAnonKey || 'unconfigured-anon-key',
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
            flowType: 'pkce',
            storageKey: 'hopper.auth',
          },
          realtime: {
            transport:
              typeof (globalThis as any).WebSocket !== 'undefined'
                ? (globalThis as any).WebSocket
                : undefined,
          },
        }
      );
