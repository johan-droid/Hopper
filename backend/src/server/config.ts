/**
 * Express Server Runtime Configuration Validator.
 *
 * Validates startup secrets, body-size caps, AI provider readiness, and CORS
 * allowlists without calling `process.exit()` so serverless cold starts fail
 * explicitly with an informative error instead of crashing the runtime silently.
 */

import { DEFAULT_DEV_JWT_SECRET } from './middleware/auth.js';
import { parseAllowedOriginsEnv } from './middleware/request-hardening.js';

export interface RuntimeConfig {
  isProduction: boolean;
  isTest: boolean;
  aiProvider: string;
  allowedOrigins: string[];
  warnings: string[];
  requestBodyLimit: string;
}

const MANDATORY_PRODUCTION_ENV = [
  // Pooled hopper_app URL for runtime queries. DIRECT_URL is reserved for CLI migrations.
  'DATABASE_URL',
  'GITHUB_APP_WEBHOOK_SECRET',
  // Server-side envelope encryption for staged GitHub tokens. Without it the
  // OAuth login would issue a session whose initial repository sync can never
  // use a credential, so production refuses to boot instead of degrading.
  'HOPPER_ENCRYPTION_KEY',
  // The OAuth callback redirects browsers here; unset means a login dead-end on
  // the API host instead of the product UI.
  'FRONTEND_URL',
];

function parseRequestBodyLimit(rawLimit: string | undefined): string {
  const requestBodyLimit = rawLimit?.trim() || '1mb';
  const bodyLimitMatch = /^(\d+(?:\.\d+)?)(b|kb|mb)?$/i.exec(requestBodyLimit);
  if (!bodyLimitMatch) {
    throw new Error('[Hopper] MAX_REQUEST_BODY must be a byte size (for example 1mb)');
  }
  const bodyUnit = (bodyLimitMatch[2] || 'b').toLowerCase();
  const bodyUnitMultiplier = bodyUnit === 'mb' ? 1024 * 1024 : bodyUnit === 'kb' ? 1024 : 1;
  const bodyLimitBytes = Number(bodyLimitMatch[1]) * bodyUnitMultiplier;
  if (!Number.isFinite(bodyLimitBytes) || bodyLimitBytes <= 0 || bodyLimitBytes > 10 * 1024 * 1024) {
    throw new Error('[Hopper] MAX_REQUEST_BODY must be greater than 0 and no more than 10mb');
  }
  return requestBodyLimit;
}

/**
 * Validate the runtime environment without terminating the process.
 * In production a missing mandatory variable throws so the deployment fails
 * loudly instead of serving traffic with degraded security.
 */
export function validateRuntimeConfig(): RuntimeConfig {
  const isProduction = process.env.NODE_ENV === 'production';
  const isTest = process.env.NODE_ENV === 'test';
  const warnings: string[] = [];
  const requestBodyLimit = parseRequestBodyLimit(process.env.MAX_REQUEST_BODY);

  if (isProduction) {
    for (const key of MANDATORY_PRODUCTION_ENV) {
      if (!process.env[key]) {
        throw new Error(`[Hopper] Missing mandatory environment variable: ${key}`);
      }
    }
    if (!process.env.GITHUB_APP_PRIVATE_KEY?.trim()) {
      throw new Error('[Hopper] Missing mandatory environment variable: GITHUB_APP_PRIVATE_KEY');
    }
    if (!process.env.JWT_SECRET && !process.env.SUPABASE_JWT_SECRET && !process.env.SUPABASE_JWT_PUBLIC_KEY) {
      throw new Error(
        '[Hopper] JWT verification requires JWT_SECRET, SUPABASE_JWT_SECRET, or SUPABASE_JWT_PUBLIC_KEY in production'
      );
    }
    if (
      (process.env.JWT_SECRET === DEFAULT_DEV_JWT_SECRET ||
        process.env.SUPABASE_JWT_SECRET === DEFAULT_DEV_JWT_SECRET) &&
      !process.env.SUPABASE_JWT_PUBLIC_KEY
    ) {
      throw new Error(
        '[Hopper] JWT_SECRET / SUPABASE_JWT_SECRET must not use the committed development default in production'
      );
    }
    const parsedProdOrigins = parseAllowedOriginsEnv(process.env.CORS_ALLOWED_ORIGINS, {
      rejectWildcard: true,
      strict: true,
    });
    if (parsedProdOrigins.length === 0) {
      throw new Error(
        '[Hopper] CORS_ALLOWED_ORIGINS must be configured in production (wildcard CORS is refused)'
      );
    }
    const compromisedRuntimePassword = Buffer.from(
      'aG9wcGVyX2FwcF9zZWN1cmVfcnVudGltZV9wYXNzd29yZA==',
      'base64'
    ).toString('utf8');
    if (process.env.DATABASE_URL?.includes(compromisedRuntimePassword)) {
      throw new Error(
        '[Hopper] DATABASE_URL uses the retired default hopper_app credential (SEC-003); rotate hopper_app out-of-band before running in production.'
      );
    }
  }

  const explicitAiProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
  const supportedAiProviders = ['mock', 'groq', 'nvidia-nim', 'anthropic', 'openai'] as const;
  if (explicitAiProvider && !supportedAiProviders.includes(explicitAiProvider as (typeof supportedAiProviders)[number])) {
    throw new Error(`[Hopper] Unsupported AI provider: ${explicitAiProvider}`);
  }

  // Provider keys are server-side only. At least one valid provider key must be
  // configured in production when AI is enabled; a missing key for the selected
  // primary provider is survivable because the gateway fails over to any other
  // configured provider before falling back to deterministic diagnosis.
  const providerKeyIsValid = (value?: string) =>
    Boolean(value && !value.includes('mock') && !value.includes('placeholder'));
  const configuredProviders = supportedAiProviders.filter((provider) => {
    if (provider === 'mock') return false;
    if (provider === 'groq') return providerKeyIsValid(process.env.GROQ_API_KEY);
    if (provider === 'nvidia-nim') return providerKeyIsValid(process.env.NVIDIA_NIM_API_KEY);
    if (provider === 'anthropic') return providerKeyIsValid(process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY);
    return providerKeyIsValid(process.env.OPENAI_API_KEY || process.env.AI_API_KEY);
  });

  const aiProvider = explicitAiProvider || (isProduction ? configuredProviders[0] || 'mock' : 'mock');

  // Production must never present deterministic/mock output as a live AI
  // diagnosis. Deterministic fallback may still occur at runtime after a
  // configured provider fails, but it cannot be selected as the provider.
  if (isProduction && aiProvider === 'mock') {
    if (!explicitAiProvider && configuredProviders.length === 0) {
      throw new Error(
        '[Hopper] AI is enabled but no valid provider key found (GROQ_API_KEY, NVIDIA_NIM_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY)'
      );
    }
    throw new Error(
      '[Hopper] AI_PROVIDER=mock is not permitted in production; configure a live provider (groq, nvidia-nim, anthropic, openai).'
    );
  }

  if (!explicitAiProvider && isProduction && configuredProviders.length > 0) {
    warnings.push(`AI_PROVIDER unset in production; defaulted to configured provider "${aiProvider}".`);
  }

  if (aiProvider !== 'mock' && isProduction && configuredProviders.length === 0) {
    throw new Error(
      '[Hopper] AI is enabled but no valid provider key found (GROQ_API_KEY, NVIDIA_NIM_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY)'
    );
  }
  if (aiProvider !== 'mock' && configuredProviders.length > 0 && !configuredProviders.includes(aiProvider as (typeof supportedAiProviders)[number])) {
    warnings.push(
      `AI provider "${aiProvider}" has no valid API key; the gateway will fail over to: ${configuredProviders.join(', ')}.`
    );
  }

  const allowedOrigins = parseAllowedOriginsEnv(process.env.CORS_ALLOWED_ORIGINS, {
    rejectWildcard: isProduction,
    strict: isProduction,
  });

  return { isProduction, isTest, aiProvider, allowedOrigins, warnings, requestBodyLimit };
}
