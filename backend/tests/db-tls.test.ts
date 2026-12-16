import { describe, it, expect } from 'vitest';
import * as tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveDatabaseSslConfig, isManagedDatabaseHost } from '../src/db/client.js';
import { SUPABASE_ROOT_2021_CA_PEM } from '../src/db/supabase-ca.js';

describe('Database TLS Verification', () => {
  it('1. enables strict TLS (rejectUnauthorized: true) for managed hosts', () => {
    const supa = resolveDatabaseSslConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres', {
      NODE_ENV: 'production',
    });
    expect(supa?.rejectUnauthorized).toBe(true);
    expect(Array.isArray(supa?.ca)).toBe(true);
    expect(supa?.ca).toContain(SUPABASE_ROOT_2021_CA_PEM);

    const pooler = resolveDatabaseSslConfig(
      'postgresql://user:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
      { NODE_ENV: 'production' }
    );
    expect(pooler?.rejectUnauthorized).toBe(true);
    expect(pooler?.ca).toContain(SUPABASE_ROOT_2021_CA_PEM);

    const neon = resolveDatabaseSslConfig('postgresql://user:pass@ep-cool.us-east-2.aws.neon.tech:5432/neondb', {
      NODE_ENV: 'production',
    });
    expect(neon?.rejectUnauthorized).toBe(true);
    expect(neon?.ca).toBeUndefined();
  });

  it('2. rejects managed host + sslmode=disable in production', () => {
    expect(() =>
      resolveDatabaseSslConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres?sslmode=disable', {
        NODE_ENV: 'production',
      })
    ).toThrow(/Refusing to disable or downgrade TLS/);
  });

  it('3. rejects managed host + PGSSLMODE=disable in production (even when URL has sslmode=require)', () => {
    expect(() =>
      resolveDatabaseSslConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres?sslmode=require', {
        NODE_ENV: 'production',
        PGSSLMODE: 'disable',
      })
    ).toThrow(/Refusing to disable or downgrade TLS/);
  });

  it('4. rejects insecure production overrides (no-verify or DATABASE_SSL_REJECT_UNAUTHORIZED=false)', () => {
    expect(() =>
      resolveDatabaseSslConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres', {
        NODE_ENV: 'production',
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
      })
    ).toThrow(/Refusing insecure PostgreSQL TLS override/);

    expect(() =>
      resolveDatabaseSslConfig('postgresql://user:pass@db.internal:5432/app?sslmode=no-verify', {
        NODE_ENV: 'production',
      })
    ).toThrow(/Refusing insecure PostgreSQL TLS override/);
  });

  it('5. preserves legitimate local development behavior', () => {
    expect(
      resolveDatabaseSslConfig('postgresql://postgres:postgres@localhost:5432/hopper_db', {
        NODE_ENV: 'development',
      })
    ).toBeUndefined();

    const devOverride = resolveDatabaseSslConfig('postgresql://u:p@db.local:5432/app?sslmode=require', {
      NODE_ENV: 'development',
      DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
    });
    expect(devOverride?.rejectUnauthorized).toBe(false);
  });

  it('6 & 7. validates custom CA from DATABASE_SSL_CA and fails closed on invalid/missing CA file', () => {
    expect(() =>
      resolveDatabaseSslConfig('postgresql://u:p@db.internal:5432/app?sslmode=require', {
        NODE_ENV: 'production',
        PGSSLROOTCERT: '/nonexistent/path/ca.crt',
      })
    ).toThrow(/PGSSLROOTCERT file not found/);

    expect(() =>
      resolveDatabaseSslConfig('postgresql://u:p@db.internal:5432/app?sslmode=require', {
        NODE_ENV: 'production',
        DATABASE_SSL_CA: 'not-a-pem-cert',
      })
    ).toThrow(/Invalid DATABASE_SSL_CA/);
  });

  it('8. verifies hostname and certificate chain in a real TLS handshake', async () => {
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

      const server = tls.createServer({ key, cert }, (socket) => socket.end('OK'));
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as { port: number };

      try {
        // Rejects untrusted self-signed cert by default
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

        // Rejects hostname mismatch even when CA is trusted
        const caConfig = resolveDatabaseSslConfig(`postgresql://u:p@localhost:${port}/db?sslmode=require`, {
          NODE_ENV: 'production',
          DATABASE_SSL_CA: cert,
        });
        await expect(
          new Promise<void>((resolve, reject) => {
            const sock = tls.connect({ host: '127.0.0.1', port, servername: 'wrong.host.example', ...caConfig }, () => {
              sock.end();
              resolve();
            });
            sock.on('error', reject);
          })
        ).rejects.toThrow();

        // Succeeds when both CA and hostname match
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

  it('9. does not treat hostname lookalikes as managed database hosts', () => {
    expect(isManagedDatabaseHost('db.example.supabase.co')).toBe(true);
    expect(isManagedDatabaseHost('supabase.co')).toBe(true);
    expect(isManagedDatabaseHost('supabase.co.attacker.example')).toBe(false);
    expect(isManagedDatabaseHost('evil-neon.tech')).toBe(false);
    expect(() =>
      resolveDatabaseSslConfig('postgresql://u:p@supabase.co.attacker.example:5432/db?sslmode=disable', {
        NODE_ENV: 'production',
      })
    ).toThrow(/Refusing to disable or downgrade TLS/);
  });

  it('11. refuses plaintext remote PostgreSQL connections in production', () => {
    expect(() =>
      resolveDatabaseSslConfig('postgresql://u:p@db.internal:5432/app', {
        NODE_ENV: 'production',
      })
    ).toThrow(/TLS is required for PostgreSQL connections in production/);

    // Local production-parity smoke tests against loopback remain allowed.
    expect(
      resolveDatabaseSslConfig('postgresql://u:p@localhost:5432/app', {
        NODE_ENV: 'production',
      })
    ).toBeUndefined();
  });

  it('10. resolves conflicting URL + PGSSLMODE parameters safely in production', () => {
    expect(() =>
      resolveDatabaseSslConfig('postgresql://u:p@db.example.supabase.co:5432/db?sslmode=verify-full', {
        NODE_ENV: 'production',
        PGSSLMODE: 'no-verify',
      })
    ).toThrow(/Refusing insecure PostgreSQL TLS override/);
  });
});
