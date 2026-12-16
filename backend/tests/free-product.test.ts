import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Payment-specific terms only: `checkout` alone also names GitHub's standard
// CI action, and the diagnosis benchmark intentionally contains sample logs
// from arbitrary user code.
const FORBIDDEN =
  /\bstripe\b|\bbilling\b|\bsubscription\b|checkout\.stripe\.com|price_id|customer_id|paid_plan|pro_dev|Upgrade to Pro|monthly_run_limit|runs_used_this_period|billing_period_reset_at|compare plans|per user\s*\/\s*month|pays for itself the first week/i;
// Diagnosis fixtures may quote arbitrary user code; Supabase auth uses the
// generic word "subscription" for its auth-state listener.
const FIXTURES = /github\/log-fetcher\.ts|auth\/useSession\.ts/i;

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|mjs|sql|json)$/.test(entry.name) ? [full] : [];
  });
}

describe('Hopper is free — no payment infrastructure remains', () => {
  it('has no billing modules or billing route', () => {
    expect(fs.existsSync(path.join(ROOT, 'src/lib/billing'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'src/server/routes/billing.ts'))).toBe(false);
  });

  it('has no payment terms in backend or frontend source and config', () => {
    const files = [
      ...sourceFiles(path.join(ROOT, 'src')),
      ...sourceFiles(path.resolve(ROOT, '../frontend/app')),
      ...sourceFiles(path.resolve(ROOT, '../frontend/src')),
      path.join(ROOT, 'package.json'),
      path.resolve(ROOT, '../package.json'),
      path.join(ROOT, '.env.example'),
      path.join(ROOT, 'supabase/seed.sql'),
      path.resolve(ROOT, '../.env.example'),
      path.resolve(ROOT, '../vercel.json'),
    ];
    const hits = files
      .filter((file) => fs.existsSync(file) && !FIXTURES.test(file))
      .filter((file) => FORBIDDEN.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file));
    expect(hits).toEqual([]);
  });

  it('does not require payment environment variables', () => {
    const env = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    expect(env).not.toMatch(/STRIPE_|ENABLE_SUBSCRIPTIONS|ENABLE_COMMERCIAL_QUOTA/);
  });
});
