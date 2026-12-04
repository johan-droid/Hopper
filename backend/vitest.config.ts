import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Several suites share a single PostgreSQL instance (budget ledger, RLS,
    // migration and benchmark tests). Running files in parallel lets one file's
    // reset race another file's assertions, so files are serialized.
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      // Coverage gates apply to runtime application code. Dev tooling that the
      // project verifies by RUNNING it (`npm run lifecycle`, the local worker,
      // offline evaluation scripts) is excluded so the percentage reflects the
      // code unit tests are meant to exercise.
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        'tests/**',
        'coverage/**',
        '**/*.d.ts',
        '**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*',
        'bin/**',
        'src/index.ts',
        'src/cli/**',
        'src/lib/ai/evaluation/**',
        'src/workers/worker-entry.ts',
      ],
    },
  },
});
