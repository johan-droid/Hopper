import { describe, it, expect, afterEach } from 'vitest';
import { createApp } from '../src/server/app.js';
import {
  InMemoryCoordination,
  setCoordinationBackend,
} from '../src/queue/coordination.js';

describe('GitHub Webhook Gateway & Auth', () => {
  afterEach(() => {
    setCoordinationBackend(null);
  });

  it('accepts a valid HMAC-SHA256 signature', async () => {
    const secret = 'test_webhook_secret_key_123';
    const payload = JSON.stringify({ action: 'completed' });
    const { generateWebhookSignature, verifyGitHubWebhookSignature } = await import(
      '../src/lib/github/app-auth.js'
    );

    expect(verifyGitHubWebhookSignature(payload, generateWebhookSignature(payload, secret), secret)).toBe(
      true
    );
  });

  it('rejects a tampered signature', async () => {
    const secret = 'test_webhook_secret_key_123';
    const { generateWebhookSignature, verifyGitHubWebhookSignature } = await import(
      '../src/lib/github/app-auth.js'
    );
    const signature = generateWebhookSignature(JSON.stringify({ a: 1 }), secret);

    expect(verifyGitHubWebhookSignature(JSON.stringify({ a: 2 }), signature, secret)).toBe(false);
    expect(verifyGitHubWebhookSignature('{}', 'missing-prefix', secret)).toBe(false);
  });

  it('builds the express application without process-level side effects', () => {
    expect(createApp()).toBeDefined();
  });

  it('acknowledges a replayed GitHub delivery without processing it again', async () => {
    const secret = 'test_webhook_secret_key_replay';
    process.env.GITHUB_APP_WEBHOOK_SECRET = secret;
    setCoordinationBackend(new InMemoryCoordination());

    const { generateWebhookSignature } = await import('../src/lib/github/app-auth.js');
    const payload = JSON.stringify({ zen: 'Design for failure.' });
    const signature = generateWebhookSignature(payload, secret);

    const server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const send = () =>
      fetch(`http://127.0.0.1:${port}/api/webhooks/github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Event': 'ping',
          'X-GitHub-Delivery': 'delivery-uuid-replay',
          'X-Hub-Signature-256': signature,
        },
        body: payload,
      });

    try {
      const first = await send();
      expect(first.status).toBe(200);
      expect(((await first.json()) as { status?: string }).status).toBe('ignored');

      const second = await send();
      expect(second.status).toBe(200);
      expect(await second.json()).toMatchObject({ status: 'duplicate_ignored', state: 'completed' });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('verifies HMAC over the exact raw request body and rejects tampered or invalid signatures', async () => {
    const secret = 'test_webhook_secret_key_raw_body';
    const prevSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;
    process.env.GITHUB_APP_WEBHOOK_SECRET = secret;
    setCoordinationBackend(new InMemoryCoordination());

    const { generateWebhookSignature } = await import('../src/lib/github/app-auth.js');
    // Semantically identical JSON with unusual whitespace/key order. If the
    // server re-serialized req.body before checking the HMAC, this valid
    // signature over the exact raw bytes would fail.
    const rawPayload = '{\n  "zen":   "Design for failure.",\n  "hook_id": 42\n}';
    const signature = generateWebhookSignature(rawPayload, secret);

    const server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const send = (body: string, sig: string, delivery: string) =>
      fetch(`http://127.0.0.1:${port}/api/webhooks/github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Event': 'ping',
          'X-GitHub-Delivery': delivery,
          'X-Hub-Signature-256': sig,
        },
        body,
      });

    try {
      const valid = await send(rawPayload, signature, 'delivery-raw-body-valid');
      expect(valid.status).toBe(200);
      expect(((await valid.json()) as { status?: string }).status).toBe('ignored');

      // Same parsed JSON, different raw bytes -> signature over old bytes must fail.
      const tamperedBytes = '{"zen":"Design for failure.","hook_id":42}';
      const tampered = await send(tamperedBytes, signature, 'delivery-raw-body-tampered');
      expect(tampered.status).toBe(401);

      const invalid = await send(rawPayload, 'sha256=' + '0'.repeat(64), 'delivery-raw-body-invalid');
      expect(invalid.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevSecret === undefined) delete process.env.GITHUB_APP_WEBHOOK_SECRET;
      else process.env.GITHUB_APP_WEBHOOK_SECRET = prevSecret;
    }
  });

  it('rejects unsigned webhook traffic', async () => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = 'test_webhook_secret_key_unsigned';

    const server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/webhooks/github`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'workflow_job' },
        body: JSON.stringify({ action: 'completed' }),
      });
      expect(res.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('handles CORS preflight for an allowed local origin', async () => {
    const server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const preflight = await fetch(`http://127.0.0.1:${port}/api/health`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:5173',
          'Access-Control-Request-Method': 'GET',
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
      expect(preflight.headers.get('access-control-allow-credentials')).toBe('true');
      expect(preflight.headers.get('access-control-max-age')).toBe('600');
      expect(preflight.headers.get('vary')).toContain('Origin');

      const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');

      const disallowed = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Origin: 'https://evil.example' },
      });
      expect(disallowed.status).toBe(200);
      expect(disallowed.headers.get('access-control-allow-origin')).toBeNull();
      expect(disallowed.headers.get('vary')).toContain('Origin');

      const sessionRes = await fetch(`http://127.0.0.1:${port}/api/auth/session`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      const sessionVary = sessionRes.headers.get('vary') || '';
      expect(sessionVary).toContain('Origin');
      expect(sessionVary).toContain('Authorization');
      expect(sessionVary).toContain('Cookie');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
