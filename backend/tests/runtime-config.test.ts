import { describe, it, expect, afterEach } from 'vitest';
import { validateRuntimeConfig } from '../src/server/app.js';

const ENV_KEYS = [
  'NODE_ENV',
  'DATABASE_URL',
  'GITHUB_APP_WEBHOOK_SECRET',
  'GITHUB_APP_PRIVATE_KEY',
  'JWT_SECRET',
  'SUPABASE_JWT_SECRET',
  'SUPABASE_JWT_PUBLIC_KEY',
  'CORS_ALLOWED_ORIGINS',
  'HOPPER_ENCRYPTION_KEY',
  'FRONTEND_URL',
  'AI_PROVIDER',
  'GROQ_API_KEY',
  'NVIDIA_NIM_API_KEY',
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'AI_API_KEY',
] as const;

const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function setProductionEnv(overrides: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {}) {
  process.env.NODE_ENV = 'production';
  process.env.DATABASE_URL = 'postgresql://runner:secret@db.example.com/hopper';
  process.env.GITHUB_APP_WEBHOOK_SECRET = 'webhook-secret-value';
  process.env.GITHUB_APP_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----';
  process.env.JWT_SECRET = 'jwt-secret-value';
  delete process.env.SUPABASE_JWT_SECRET;
  delete process.env.SUPABASE_JWT_PUBLIC_KEY;
  process.env.CORS_ALLOWED_ORIGINS = 'https://app.hopper.example';
  process.env.HOPPER_ENCRYPTION_KEY = 'fixture-encryption-key-32-bytes-minimum';
  process.env.FRONTEND_URL = 'https://app.hopper.example';
  delete process.env.GROQ_API_KEY;
  delete process.env.NVIDIA_NIM_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.AI_API_KEY;
  delete process.env.AI_PROVIDER;

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

describe('Production runtime configuration', () => {
  it('refuses mock AI provider in production even when live keys are configured', () => {
    setProductionEnv({ AI_PROVIDER: 'mock', GROQ_API_KEY: 'fixture-groq-provider-key' });
    expect(() => validateRuntimeConfig()).toThrow(/AI_PROVIDER=mock is not permitted in production/i);
  });

  it('auto-selects configured live provider when AI_PROVIDER is unset in production', () => {
    setProductionEnv({ GROQ_API_KEY: 'fixture-groq-provider-key' });
    const config = validateRuntimeConfig();
    expect(config.isProduction).toBe(true);
    expect(config.aiProvider).toBe('groq');
    expect(config.warnings.some((w) => w.includes('defaulted to configured provider "groq"'))).toBe(true);
  });

  it('refuses an unset AI provider in production when no live provider key is configured', () => {
    setProductionEnv();
    expect(() => validateRuntimeConfig()).toThrow(/no valid provider key found/i);
  });

  it('accepts a live provider with a valid key in production', () => {
    setProductionEnv({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'fixture-groq-provider-key' });
    const config = validateRuntimeConfig();
    expect(config.isProduction).toBe(true);
    expect(config.aiProvider).toBe('groq');
  });

  it('refuses a live provider in production when no provider key is configured', () => {
    setProductionEnv({ AI_PROVIDER: 'anthropic' });
    expect(() => validateRuntimeConfig()).toThrow(/no valid provider key found/i);
  });

  it('refuses the retired default hopper_app credential in production DATABASE_URL (SEC-003)', () => {
    const retired = Buffer.from('aG9wcGVyX2FwcF9zZWN1cmVfcnVudGltZV9wYXNzd29yZA==', 'base64').toString('utf8');
    setProductionEnv({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'fixture-groq-provider-key',
      DATABASE_URL: `postgresql://hopper_app:${retired}@db.example.com:5432/hopper`,
    });
    expect(() => validateRuntimeConfig()).toThrow(/SEC-003/);
  });

  it('refuses wildcard and blank CORS_ALLOWED_ORIGINS in production', () => {
    setProductionEnv({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'fixture-groq-provider-key',
      CORS_ALLOWED_ORIGINS: '*',
    });
    expect(() => validateRuntimeConfig()).toThrow(/wildcard/i);

    setProductionEnv({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'fixture-groq-provider-key',
      CORS_ALLOWED_ORIGINS: 'https://app.hopper.example, *',
    });
    expect(() => validateRuntimeConfig()).toThrow(/wildcard/i);

    setProductionEnv({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'fixture-groq-provider-key',
      CORS_ALLOWED_ORIGINS: '   ,  ',
    });
    expect(() => validateRuntimeConfig()).toThrow(/CORS_ALLOWED_ORIGINS must be configured/i);
  });

  it('normalizes trailing slashes in CORS_ALLOWED_ORIGINS', () => {
    setProductionEnv({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'fixture-groq-provider-key',
      CORS_ALLOWED_ORIGINS: 'https://app.hopper.example/, https://admin.hopper.example',
    });
    const config = validateRuntimeConfig();
    expect(config.allowedOrigins).toEqual(['https://app.hopper.example', 'https://admin.hopper.example']);
  });
});
