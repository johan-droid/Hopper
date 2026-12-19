#!/usr/bin/env node
/**
 * SEC-003 Operator Script: Rotate `hopper_app` PostgreSQL runtime role credential
 * and verify that the retired baseline credential from migration 0008 is rejected.
 *
 * Usage (authorized operator only):
 *   DIRECT_URL=postgresql://postgres:<admin>@<host>:5432/postgres \
 *   NEW_HOPPER_APP_PASSWORD="<32+ char random secret>" \
 *   node backend/scripts/rotate-runtime-role.mjs
 */

import pg from 'pg';

const { Client } = pg;

const RETIRED_PASSWORD = Buffer.from(
  'aG9wcGVyX2FwcF9zZWN1cmVfcnVudGltZV9wYXNzd29yZA==',
  'base64'
).toString('utf8');

function validatePassword(password) {
  if (!password || password.length < 24) {
    throw new Error('NEW_HOPPER_APP_PASSWORD must be at least 24 characters.');
  }
  if (password === RETIRED_PASSWORD || password.includes('hopper_app_secure')) {
    throw new Error('NEW_HOPPER_APP_PASSWORD must not reuse the retired baseline credential.');
  }
}

async function main() {
  const directUrl = process.env.DIRECT_URL;
  const newPassword = process.env.NEW_HOPPER_APP_PASSWORD;

  if (!directUrl) {
    throw new Error('DIRECT_URL is required (administrative connection).');
  }
  validatePassword(newPassword);

  const adminClient = new Client({ connectionString: directUrl });
  await adminClient.connect();
  try {
    const roleCheck = await adminClient.query(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'hopper_app'"
    );
    if (roleCheck.rows.length === 0) {
      throw new Error('Role hopper_app does not exist in target database.');
    }
    const { rolsuper, rolbypassrls } = roleCheck.rows[0];
    if (rolsuper || rolbypassrls) {
      throw new Error('SECURITY VIOLATION: hopper_app has superuser or bypassrls privileges.');
    }

    // Use the SECURITY DEFINER helper (0022) so the password travels as a bind
    // parameter and never appears in SQL text, logs, or pg_stat_activity.
    await adminClient.query('SELECT public.hopper_set_runtime_role_password($1)', [newPassword]);
    await adminClient.query(
      'ALTER ROLE hopper_app WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT'
    );
    console.log('[SEC-003] Rotated hopper_app role password and verified least-privilege attributes.');
  } finally {
    await adminClient.end();
  }

  // Verify new credential connects and retired credential is rejected
  const parsed = new URL(directUrl);
  const testWithPassword = async (password) => {
    const testUrl = new URL(parsed.toString());
    testUrl.username = 'hopper_app';
    testUrl.password = password;
    const client = new Client({ connectionString: testUrl.toString() });
    try {
      await client.connect();
      await client.query('SELECT 1');
      return true;
    } catch {
      return false;
    } finally {
      await client.end().catch(() => undefined);
    }
  };

  const newOk = await testWithPassword(newPassword);
  if (!newOk) {
    throw new Error('Verification failed: hopper_app could not connect with NEW_HOPPER_APP_PASSWORD.');
  }

  const oldAccepted = await testWithPassword(RETIRED_PASSWORD);
  if (oldAccepted) {
    throw new Error('Verification failed: retired baseline password is still accepted.');
  }

  console.log('[SEC-003] Verified: new credential accepted, retired credential rejected.');
}

main().catch((err) => {
  const safeMessage = String(err?.message || err)
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[REDACTED_DB_URI]')
    .slice(0, 300);
  console.error('[SEC-003] Rotation failed:', safeMessage);
  process.exit(1);
});
