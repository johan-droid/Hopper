import { defineConfig, devices } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:4173';

/**
 * The web server runs the production Next.js build (`next build` + `next start`),
 * so these tests cover the real bundle, the real router and the SPA fallback —
 * not the dev server.
 *
 * Supabase is pointed at a syntactically valid but non-existent project so the
 * app takes its real anonymous path. No credential in this file is usable.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [['list']],
  expect: {
    timeout: 7_000,
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.02 },
  },
  use: {
    baseURL: BASE_URL,
    trace: 'off',
    video: 'off',
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'dark',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: 'npm run build && npx next start --hostname 127.0.0.1 --port 4173',
    url: BASE_URL,
    // Always boot the build produced by this test run. Reusing a local server
    // can serve HTML from one build while `.next` was overwritten by another,
    // leaving browser assets on stale chunk IDs.
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      // Inlined into the client bundle at build time (NEXT_PUBLIC_*) — the
      // webServer env applies to the `npm run build` step too.
      NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'e2e-anonymous-key-not-a-real-credential',
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'e2e-anonymous-key-not-a-real-credential',
    },
  },
});
