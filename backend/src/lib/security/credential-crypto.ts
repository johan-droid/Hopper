/**
 * Authenticated Envelope Encryption for Backend Credentials & Webhook URLs.
 *
 * Uses AES-256-GCM with per-encryption random 96-bit IVs and 128-bit auth tags.
 * Requires a server-side master key supplied via `HOPPER_ENCRYPTION_KEY` (32-byte
 * hex/base64 or passphrase derived cleanly per key version via scrypt). Never falls
 * back to hardcoded weak keys in production. Supports key rotation via
 * `HOPPER_ENCRYPTION_KEY_ID` and `HOPPER_ENCRYPTION_PREVIOUS_KEYS`.
 */

import crypto from 'node:crypto';

const ENVELOPE_VERSION = 'v1';
const IV_BYTES = 12;
const KEY_BYTES = 32;

export interface ParsedKeyRing {
  primaryId: string;
  keys: Map<string, Buffer>;
}

function normalizeKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === KEY_BYTES && b64.toString('base64').replace(/=+$/, '') === trimmed.replace(/=+$/, '')) {
    return b64;
  }
  return crypto.scryptSync(trimmed, 'hopper-envelope-v1-salt', KEY_BYTES);
}

/**
 * Resolves the encryption keyring from environment or explicit argument.
 * Throws loudly if no encryption key is configured instead of weakening security.
 */
export function resolveEncryptionKeyRing(explicitPrimaryKey?: string): ParsedKeyRing {
  const primarySecret = explicitPrimaryKey ?? process.env.HOPPER_ENCRYPTION_KEY;
  if (!primarySecret || !primarySecret.trim()) {
    throw new Error('HOPPER_ENCRYPTION_KEY must be configured for server-side credential encryption');
  }

  const primaryId = (process.env.HOPPER_ENCRYPTION_KEY_ID || 'k1').trim();
  const keys = new Map<string, Buffer>();
  keys.set(primaryId, normalizeKeyMaterial(primarySecret));

  // Optional comma-separated "keyId:secret" entries for seamless zero-downtime key rotation
  const previousRaw = process.env.HOPPER_ENCRYPTION_PREVIOUS_KEYS;
  if (previousRaw) {
    for (const pair of previousRaw.split(',')) {
      const idx = pair.indexOf(':');
      if (idx <= 0) continue;
      const keyId = pair.slice(0, idx).trim();
      const secret = pair.slice(idx + 1).trim();
      if (keyId && secret && !keys.has(keyId)) {
        keys.set(keyId, normalizeKeyMaterial(secret));
      }
    }
  }

  return { primaryId, keys };
}

export function encryptSecret(plaintext: string, explicitPrimaryKey?: string): string {
  if (!plaintext) {
    throw new Error('Cannot encrypt empty credential payload');
  }

  const ring = resolveEncryptionKeyRing(explicitPrimaryKey);
  const key = ring.keys.get(ring.primaryId)!;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${ENVELOPE_VERSION}:${ring.primaryId}`, 'utf8'));

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    ENVELOPE_VERSION,
    ring.primaryId,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

export function decryptSecret(envelope: string, explicitPrimaryKey?: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 5 || parts[0] !== ENVELOPE_VERSION) {
    throw new Error('Invalid encrypted credential envelope format');
  }

  const [, keyId, ivB64, tagB64, ciphertextB64] = parts;
  const ring = resolveEncryptionKeyRing(explicitPrimaryKey);
  const key = ring.keys.get(keyId);
  if (!key) {
    throw new Error(`Decryption key '${keyId}' is not present in configured keyring`);
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAAD(Buffer.from(`${ENVELOPE_VERSION}:${keyId}`, 'utf8'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Redacts a secret into a safe preview string so raw tokens never appear in API payloads.
 */
export function maskSecretValue(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}
