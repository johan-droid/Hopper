import { describe, it, expect } from 'vitest';
import * as tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveDatabaseSslConfig } from '../src/db/client.js';

describe('Database TLS Verification', () => {
  it('disables TLS for local non-SSL connection strings', () => {
    const ssl = resolveDatabaseSslConfig('postgresql://postgres:postgres@localhost:5432/hopper_db', {
      NODE_ENV: 'development',
    });
    expect(ssl).toBeUndefined();
  });

  it('enforces rejectUnauthorized: true for managed hosts and sslmode=require', () => {
    const supa = resolveDatabaseSslConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres', {
      NODE_ENV: 'production',
    });
    expect(supa?.rejectUnauthorized).toBe(true);

    const req = resolveDatabaseSslConfig('postgresql://user:pass@db.internal:5432/app?sslmode=require', {
      NODE_ENV: 'production',
    });
    expect(req?.rejectUnauthorized).toBe(true);
  });

  it('refuses insecure override in production even if DATABASE_SSL_REJECT_UNAUTHORIZED=false', () => {
    const ssl = resolveDatabaseSslConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres', {
      NODE_ENV: 'production',
      DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
    });
    expect(ssl?.rejectUnauthorized).toBe(true);
  });

  it('allows explicit insecure override only outside production', () => {
    const ssl = resolveDatabaseSslConfig('postgresql://user:pass@db.local:5432/app?sslmode=require', {
      NODE_ENV: 'development',
      DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
    });
    expect(ssl?.rejectUnauthorized).toBe(false);
  });

  it('loads custom CA from DATABASE_SSL_CA and verifies a real TLS handshake', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hopper-tls-test-'));
    const keyPath = path.join(tmpDir, 'server.key');
    const certPath = path.join(tmpDir, 'server.crt');

    try {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          keyPath,
          '-out',
          certPath,
          '-days',
          '1',
          '-subj',
          '/CN=localhost',
          '-addext',
          'subjectAltName=DNS:localhost,IP:127.0.0.1',
        ],
        { stdio: 'ignore' }
      );

      const key = fs.readFileSync(keyPath, 'utf8');
      const cert = fs.readFileSync(certPath, 'utf8');

      const server = tls.createServer({ key, cert }, (socket) => {
        socket.end('OK');
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as { port: number };

      try {
        // 1. Default strict config rejects untrusted self-signed cert
        const strictConfig = resolveDatabaseSslConfig(`postgresql://u:p@localhost:${port}/db?sslmode=require`, {
          NODE_ENV: 'production',
        });
        await expect(
          new Promise<void>((resolve, reject) => {
            const sock = tls.connect({ host: '127.0.0.1', port, servername: 'localhost', ...strictConfig }, () => {
              sock.end();
              resolve();
            });
            sock.on('error', reject);
          })
        ).rejects.toThrow();

        // 2. With DATABASE_SSL_CA set, handshake verifies chain & hostname and succeeds
        const caConfig = resolveDatabaseSslConfig(`postgresql://u:p@localhost:${port}/db?sslmode=require`, {
          NODE_ENV: 'production',
          DATABASE_SSL_CA: cert,
        });
        await new Promise<void>((resolve, reject) => {
          const sock = tls.connect({ host: '127.0.0.1', port, servername: 'localhost', ...caConfig }, () => {
            sock.end();
            resolve();
          });
          sock.on('error', reject);
        });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
