import { describe, expect, it } from 'vitest';
import { normalizeFailureLog } from '../src/lib/parser/ci-log-pipeline.js';

describe('mandatory CI log pipeline', () => {
  it('scrubs raw log, commit diff, and workflow context before diagnosis use', () => {
    const fakeGithubToken = ['ghp_', '1234567890abcdefghijklmnopqrstuvwxyzAB'].join('');
    const result = normalizeFailureLog(`FAIL\nTOKEN=${fakeGithubToken}`, 'build', 'test', {
      commitDiff: '+ DB_PASSWORD=secret-password-value',
      workflowDefinition: 'env: API_TOKEN=token-secret-value',
    });
    expect(result.sliced.cleanedSnippet).not.toContain('ghp_');
    expect(result.context.commitDiff).not.toContain('secret-password-value');
    expect(result.context.workflowDefinition).not.toContain('token-secret-value');
    expect(result.fingerprint.signatureHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
