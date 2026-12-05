import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  // Unit tests live in src/; e2e/*.spec.ts belongs to Playwright and must never
  // be collected by Vitest. The frontend app itself is built and served by
  // Next.js (`next dev` / `next build`); there is no Vite dev server or
  // `vite build` — `next.config.mjs` owns the /api rewrite.
  test: {
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
  },
});
