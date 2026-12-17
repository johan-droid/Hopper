import { describe, it, expect } from 'vitest';
import { sliceFailedStepLog } from '../src/lib/parser/log-slicer.js';
import { computeFailureSignature } from '../src/lib/parser/fingerprinter.js';

describe('Backend Smoke Tests', () => {
  describe('Log Slicing', () => {
    it('should slice and redact CI log with scrubber patterns', () => {
      const exampleAwsKey = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
      const exampleAnthropicKey = ['sk-ant-', 'thirteen-characters-but-enough'].join('');
      const exampleGithubToken = ['ghp_', 'uSLQpRfT1234567890123456789012345678'].join('');
      const exampleDbUrl = ['postgres://user:', 'pwd', '@host:5432/db'].join('');
      const exampleJwt = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWQiOiJhZG1pZF9ub25jZTI1', 'signature'].join('.');
      const NOISY_CI_LOG = [
        '\u001b[32m:: group ::Checkout\u001b[0m',
        exampleAwsKey,
        exampleAnthropicKey,
        exampleGithubToken,
        exampleDbUrl,
        `Bearer ${exampleJwt}`,
        'Tests:       1 failed, 99 passed',
        'tests/auth/login.spec.ts > Timeout 30000ms exceeded waiting for selector "#submit-btn"',
        'Error: Timeout of 30000ms exceeded waiting for selector "#submit-btn"',
      ].join('\n');

      const result = sliceFailedStepLog(NOISY_CI_LOG, 45);

      expect(result.cleanedSnippet.length).toBeLessThanOrEqual(4000);
      expect(result.highlightedLines.length).toBeLessThanOrEqual(45);
      expect(result.cleanedSnippet).not.toContain('\u001b');
      expect(result.cleanedSnippet).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
      
      expect(result.cleanedSnippet).not.toContain(exampleAwsKey);
      expect(result.cleanedSnippet).not.toContain(exampleAnthropicKey);
      expect(result.cleanedSnippet).not.toContain(exampleGithubToken);
      expect(result.cleanedSnippet).not.toContain(exampleDbUrl);
      expect(result.cleanedSnippet).not.toContain(exampleJwt);
      
      expect(result.cleanedSnippet).toContain('Timeout 30000ms');
      expect(result.cleanedSnippet).toContain('login.spec.ts');
      expect(result.cleanedSnippet).toContain('[REDACTED');
    });

    it('should produce deterministic fingerprint', () => {
      // Use the exact same stack trace to verify the fingerprinter is deterministic
      const stackTrace = 'Error: Timeout of 30000ms exceeded waiting for selector "#submit-btn"\n    at process.nextTick (.timers.js: node:internal)\n    at Window.wrap (.js: node:internal)\n    at tests/auth/login.spec.ts:42:18';
      
      const result1 = computeFailureSignature(
        ' CI Pipeline',
        'Run Playwright suite',
        'tests/auth/login.spec.ts',
        stackTrace
      );
      
      const result2 = computeFailureSignature(
        ' CI Pipeline',
        'Run Playwright suite',
        'tests/auth/login.spec.ts',
        stackTrace
      );
      
      // The fingerprinter should produce identical results for identical inputs
      expect(result1.signatureHash).toBe(result2.signatureHash);
      expect(result1.normalizedTemplate).toBe(result2.normalizedTemplate);
    });
  });
});
