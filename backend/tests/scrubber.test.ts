import { describe, it, expect } from 'vitest';
import { scrubSecrets } from '../src/lib/parser/secret-scrubber.js';
import { sliceFailedStepLog } from '../src/lib/parser/log-slicer.js';
import { errorHandlerMiddleware, ApiError } from '../src/server/middleware/error-handler.js';

describe('Secret Scrubber (Zero-Leakage Assurance)', () => {
  it('should scrub GitHub classic and fine-grained personal access tokens', () => {
    const raw =
      'Failed to clone with token: ghp_1234567890abcdefghijklmnopqrstuvwxyzAB and pat: github_pat_11ABCDEFG_0123456789abcdefghijklmnopqrstuvwxyz';
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain('ghp_1234567890');
    expect(scrubbed).not.toContain('github_pat_11ABCDEFG');
    expect(scrubbed).toContain('[REDACTED_GITHUB_TOKEN]');
    expect(scrubbed).toContain('Failed to clone with token:');
  });

  it('should scrub OpenAI, Anthropic, Slack, and Google API keys', () => {
    const raw =
      'OpenAI: sk-abcdefghijklmnopqrstuvwxyz1234 Anthropic: sk-ant-api03-abcdefghijklmnop Slack: xoxb-1234567890-abcdefg Google: AIzaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGtQe0';
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain('sk-abcdef');
    expect(scrubbed).not.toContain('sk-ant-api03');
    expect(scrubbed).not.toContain('xoxb-1234567890');
    expect(scrubbed).not.toContain('AIzaSyDaGmWKa4JsXZ');
    expect(scrubbed).toContain('[REDACTED_API_KEY]');
    expect(scrubbed).toContain('[REDACTED_ANTHROPIC_KEY]');
    expect(scrubbed).toContain('[REDACTED_SLACK_TOKEN]');
    expect(scrubbed).toContain('[REDACTED_GOOGLE_API_KEY]');
  });

  it('should scrub AWS keys, secret env assignments, Authorization headers, and Bearer JWTs', () => {
    const raw = [
      'AWS_KEY=AKIAIOSFODNN7EXAMPLE',
      'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      'Authorization: Basic dXNlcjpwYXNzd29yZA==',
      'auth: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-zheader',
      'DB_PASSWORD="my-super-secret-password"',
    ].join('\n');
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(scrubbed).not.toContain('wJalrXUtnFEMI');
    expect(scrubbed).not.toContain('dXNlcjpwYXNzd29yZA==');
    expect(scrubbed).not.toContain('eyJhbGciOiJI');
    expect(scrubbed).not.toContain('my-super-secret-password');
    expect(scrubbed).toContain('[REDACTED_AWS_KEY]');
    expect(scrubbed).toContain('AWS_SECRET_ACCESS_KEY=[REDACTED_SECRET]');
    expect(scrubbed).toContain('Authorization: Basic [REDACTED_AUTH_CREDENTIAL]');
    expect(scrubbed).toContain('Bearer [REDACTED_JWT]');
    expect(scrubbed).toContain('DB_PASSWORD=[REDACTED_SECRET]');
  });

  it('should scrub database connection URIs with embedded passwords', () => {
    const raw = 'Connecting to postgresql://admin:SuperSecret123@db.supabase.co:5432/mydb';
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain('SuperSecret123');
    expect(scrubbed).toContain('postgresql://[REDACTED_DB_URI]');
  });

  it('should scrub RSA and OpenSSH private key blocks', () => {
    const raw = `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA0mockdata1234567890abcdef
-----END RSA PRIVATE KEY-----
-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmU=
-----END OPENSSH PRIVATE KEY-----`;
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain('mockdata1234567890');
    expect(scrubbed).not.toContain('b3BlbnNzaC1rZXktdjE');
    expect(scrubbed).toContain('[REDACTED_PRIVATE_KEY]');
  });

  it('preserves ordinary package names, timestamps, booleans, and diagnostic context without false positives', () => {
    const raw = [
      '2026-12-16T10:00:00.000Z ERROR TypeError: Cannot read properties of undefined (reading "id")',
      'at node_modules/@supabase/supabase-js/dist/main/index.js:42:11',
      'DEBUG=false LOG_LEVEL=info NODE_ENV=test',
    ].join('\n');
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).toBe(raw);
  });

  it('prevents secrets from surviving log slicing and API error responses', () => {
    const rawLog = '2026-12-16T10:00:00Z FAIL src/db.test.ts\nError: connect ECONNREFUSED postgresql://user:SecretPass99@db.internal:5432/app\nGITHUB_TOKEN=ghp_1234567890abcdefghijklmnopqrstuvwxyzAB';
    const sliced = sliceFailedStepLog(rawLog);
    expect(sliced.cleanedSnippet).not.toContain('SecretPass99');
    expect(sliced.cleanedSnippet).not.toContain('ghp_1234567890');
    expect(sliced.cleanedSnippet).toContain('FAIL src/db.test.ts');

    let jsonPayload: any = null;
    const res: any = {
      getHeader: () => 'req-1',
      status: () => ({ json: (body: any) => { jsonPayload = body; } }),
    };
    errorHandlerMiddleware(
      ApiError.badRequest('Failed on postgresql://admin:LeakMe123@db.local:5432/prod'),
      { path: '/api/test', method: 'GET', headers: {} } as any,
      res,
      () => {}
    );
    expect(jsonPayload.error.message).not.toContain('LeakMe123');
    expect(jsonPayload.error.message).toContain('[REDACTED_DB_URI]');
  });
});
