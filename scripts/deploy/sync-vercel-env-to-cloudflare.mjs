#!/usr/bin/env node
/**
 * Sync environment variables from the existing Vercel `hopper` project into
 * Cloudflare Worker secrets without printing secret values to stdout/logs.
 *
 * Usage:
 *   node scripts/deploy/sync-vercel-env-to-cloudflare.mjs [--env <cf-env>] [--source-env production|preview] [--origin https://<worker-url>] [--dry-run]
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BACKEND_SECRET_KEYS = new Set([
  'DATABASE_URL',
  'DIRECT_URL',
  'JWT_SECRET',
  'SUPABASE_URL',
  'SUPABASE_JWT_SECRET',
  'SUPABASE_JWT_PUBLIC_KEY',
  'GITHUB_APP_ID',
  'GITHUB_APP_CLIENT_ID',
  'GITHUB_APP_CLIENT_SECRET',
  'GITHUB_APP_WEBHOOK_SECRET',
  'GITHUB_APP_PRIVATE_KEY',
  'GROQ_API_KEY',
  'NVIDIA_NIM_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'CRON_SECRET',
]);

const FRONTEND_PUBLIC_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
];

function parseArgs(argv) {
  const opts = {
    sourceEnv: 'production',
    cfEnv: '',
    origin: '',
    project: 'hopper',
    scope: 'johan-droids-projects',
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--source-env' && argv[i + 1]) opts.sourceEnv = argv[++i];
    else if (arg === '--env' && argv[i + 1]) opts.cfEnv = argv[++i];
    else if (arg === '--origin' && argv[i + 1]) opts.origin = argv[++i].replace(/\/$/, '');
    else if (arg === '--project' && argv[i + 1]) opts.project = argv[++i];
    else if (arg === '--scope' && argv[i + 1]) opts.scope = argv[++i];
    else if (arg === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

function parseDotEnv(content) {
  const out = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).replace(/\\n/g, '\n');
    }
    out[key] = val;
  }
  return out;
}

function runCapture(cmd, args) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  // 1. Verify Cloudflare auth upfront before pulling secrets.
  try {
    execFileSync('npx', ['wrangler', 'whoami'], {
      stdio: 'pipe',
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
    });
  } catch {
    console.error(
      '[cf:sync-env] Cloudflare CLI is not authenticated.\n' +
        'Run `npx wrangler login` (or export CLOUDFLARE_API_TOKEN & CLOUDFLARE_ACCOUNT_ID) and retry.'
    );
    process.exit(1);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hopper-cf-sync-'));
  fs.chmodSync(tmpDir, 0o700);
  const pulledEnvPath = path.join(tmpDir, 'vercel.env');
  const cfSecretsPath = path.join(tmpDir, 'cf-secrets.json');

  try {
    console.log(
      `[cf:sync-env] Pulling ${opts.sourceEnv} variables from Vercel project "${opts.project}"...`
    );
    runCapture('vercel', [
      'env',
      'pull',
      pulledEnvPath,
      '--environment',
      opts.sourceEnv,
      '--project',
      opts.project,
      '--scope',
      opts.scope,
      '--yes',
    ]);

    const parsed = parseDotEnv(fs.readFileSync(pulledEnvPath, 'utf8'));
    const secretsPayload = {};

    for (const key of BACKEND_SECRET_KEYS) {
      if (parsed[key] && parsed[key].length > 0) {
        secretsPayload[key] = parsed[key];
      }
    }

    if (opts.origin) {
      secretsPayload.APP_URL = opts.origin;
      secretsPayload.FRONTEND_URL = opts.origin;
      secretsPayload.CORS_ALLOWED_ORIGINS = opts.origin;
    } else {
      for (const originKey of ['APP_URL', 'FRONTEND_URL', 'CORS_ALLOWED_ORIGINS']) {
        if (parsed[originKey]) {
          secretsPayload[originKey] = parsed[originKey];
        }
      }
      console.warn(
        '[cf:sync-env] WARN: `--origin https://<worker-url>` was omitted; retaining Vercel URL values for APP_URL/FRONTEND_URL/CORS_ALLOWED_ORIGINS.'
      );
    }

    const keys = Object.keys(secretsPayload).sort();
    console.log(
      `[cf:sync-env] Prepared ${keys.length} Worker secret keys (values hidden): ${keys.join(', ')}`
    );

    const presentPublic = FRONTEND_PUBLIC_KEYS.filter((k) => Boolean(parsed[k]));
    console.log(
      `[cf:sync-env] Frontend build-time public keys present in Vercel (${presentPublic.join(', ')}). Ensure these are also configured in Cloudflare Workers Builds -> Build variables.`
    );

    if (opts.dryRun) {
      console.log('[cf:sync-env] Dry-run enabled; skipping `wrangler secret bulk`.');
      return;
    }

    fs.writeFileSync(cfSecretsPath, JSON.stringify(secretsPayload), { mode: 0o600 });
    const wranglerArgs = ['wrangler', 'secret', 'bulk', cfSecretsPath];
    if (opts.cfEnv) {
      wranglerArgs.push('--env', opts.cfEnv);
    }

    execFileSync('npx', wranglerArgs, { stdio: 'inherit' });
    console.log('[cf:sync-env] Worker secrets uploaded to Cloudflare.');
  } finally {
    for (const p of [pulledEnvPath, cfSecretsPath]) {
      try {
        if (fs.existsSync(p)) {
          fs.writeFileSync(p, '');
          fs.unlinkSync(p);
        }
      } catch {
        // Best-effort cleanup
      }
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  }
}

main();
