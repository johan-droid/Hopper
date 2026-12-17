import { describe, it, expect } from 'vitest';
import { scrubSecrets } from '../src/lib/parser/secret-scrubber.js';
import { sliceFailedStepLog } from '../src/lib/parser/log-slicer.js';
import { errorHandlerMiddleware, ApiError } from '../src/server/middleware/error-handler.js';

describe('Secret Scrubber (Zero-Leakage Assurance)', () => {
  // Concatenated so GitHub secret scanning does not flag documentation example values.
  const googleApiKey = ['AIza', 'SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGtQe0'].join('');
  const awsKeyId = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
  const awsTempKeyId = ['ASIA', 'IOSFODNN7EXAMPLE'].join('');
  const githubClassicToken = ['ghp_', '1234567890abcdefghijklmnopqrstuvwxyzAB'].join('');
  const githubFineGrainedToken = ['github_pat_', '11ABCDEFG_0123456789abcdefghijklmnopqrstuvwxyz'].join('');
  const openAiKey = ['sk-', 'abcdefghijklmnopqrstuvwxyz1234'].join('');
  const anthropicKey = ['sk-ant-', 'api03-abcdefghijklmnop'].join('');
  const slackToken = ['xoxb-', '1234567890-abcdefg'].join('');

  it('should scrub GitHub classic and fine-grained personal access tokens', () => {
    const raw =
      `Failed to clone with token: ${githubClassicToken} and pat: ${githubFineGrainedToken}`;
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain('ghp_1234567890');
    expect(scrubbed).not.toContain('github_pat_11ABCDEFG');
    expect(scrubbed).toContain('[REDACTED_GITHUB_TOKEN]');
    expect(scrubbed).toContain('Failed to clone with token:');
  });

  it('should scrub OpenAI, Anthropic, Slack, and Google API keys', () => {
    const raw =
      `OpenAI: ${openAiKey} Anthropic: ${anthropicKey} Slack: ${slackToken} Google: ${googleApiKey}`;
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
      `AWS_KEY=${awsKeyId}`,
      'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      'Authorization: Basic dXNlcjpwYXNzd29yZA==',
      'auth: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-zheader',
      'DB_PASSWORD="my-super-secret-password"',
    ].join('\n');
    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain(awsKeyId);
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

  it('scrubs a long minified log within the ReDoS budget', () => {
    const payload = `Authorization: Bearer ${'x'.repeat(50_000)} GITHUB_TOKEN=ghs_${'a'.repeat(35)} AWS_SECRET_ACCESS_KEY=${'z'.repeat(48)} ${'n'.repeat(50_000)}`;
    const start = performance.now();
    const scrubbed = scrubSecrets(payload);
    expect(performance.now() - start).toBeLessThan(100);
    expect(scrubbed).not.toContain('ghs_');
    expect(scrubbed).not.toContain('AWS_SECRET_ACCESS_KEY=z');
  });

  it('covers required CI credential families together within the time bound', () => {
    const raw = [
      `ghp_${'a'.repeat(30)}`, `gho_${'b'.repeat(30)}`, `ghs_${'c'.repeat(30)}`, `ghu_${'d'.repeat(30)}`,
      `github_pat_${'e'.repeat(30)}`, awsKeyId, awsTempKeyId,
      'AWS_SECRET_ACCESS_KEY=secret-value-123', 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature123456',
      'Authorization: Basic dXNlcjpwYXNz', 'postgres://user:secret@db.example/app',
      'redis://user:secret@cache.example/0', 'mongodb+srv://user:secret@db.example/app',
      'https://user:token@service.example/path', 'PRIVATE_KEY=private-value-123', 'APP_API_KEY=api-value-123',
      '-----BEGIN RSA PRIVATE KEY-----\nkey-material-line\n-----END RSA PRIVATE KEY-----',
      'x'.repeat(50_000),
    ].join(' ');
    const started = performance.now();
    const clean = scrubSecrets(raw);
    expect(performance.now() - started).toBeLessThan(100);
    for (const secret of ['ghp_', 'gho_', 'ghs_', 'ghu_', 'github_pat_', 'AKIAIOS', 'ASIAIOS', 'secret-value-123', 'eyJhbGci', 'dXNlcjpwYXNz', 'postgres://user:secret', 'redis://user:secret', 'mongodb+srv://user:secret', 'https://user:token', 'private-value-123', 'api-value-123', 'key-material-line']) {
      expect(clean).not.toContain(secret);
    }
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
    const rawLog = `2026-12-16T10:00:00Z FAIL src/db.test.ts\nError: connect ECONNREFUSED postgresql://user:SecretPass99@db.internal:5432/app\nGITHUB_TOKEN=${githubClassicToken}`;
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
