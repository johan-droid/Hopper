import { describe, it, expect, afterEach } from 'vitest';
import { validateRuntimeConfig } from '../src/server/app.js';

const ENV_KEYS = [
  'NODE_ENV',
  'DATABASE_URL',
  'GITHUB_APP_WEBHOOK_SECRET',
  'GITHUB_APP_PRIVATE_KEY',
  'JWT_SECRET',
  'CORS_ALLOWED_ORIGINS',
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
  process.env.CORS_ALLOWED_ORIGINS = 'https://app.hopper.example';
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
    setProductionEnv({ AI_PROVIDER: 'mock', GROQ_API_KEY: 'gsk_live_provider_key' });
    expect(() => validateRuntimeConfig()).toThrow(/AI_PROVIDER=mock is not permitted in production/i);
  });

  it('refuses an unset AI provider in production instead of defaulting to mock', () => {
    setProductionEnv({ GROQ_API_KEY: 'gsk_live_provider_key' });
    expect(() => validateRuntimeConfig()).toThrow(/AI_PROVIDER=mock is not permitted in production/i);
  });

  it('accepts a live provider with a valid key in production', () => {
    setProductionEnv({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'gsk_live_provider_key' });
    const config = validateRuntimeConfig();
    expect(config.isProduction).toBe(true);
    expect(config.aiProvider).toBe('groq');
  });

  it('refuses a live provider in production when no provider key is configured', () => {
    setProductionEnv({ AI_PROVIDER: 'anthropic' });
    expect(() => validateRuntimeConfig()).toThrow(/no valid provider key found/i);
  });
});
