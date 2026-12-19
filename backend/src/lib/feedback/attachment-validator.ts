/**
 * Binary Magic-Byte Attachment Validator & Filename Sanitizer.
 * Verifies actual image file headers (PNG, JPEG, WEBP) instead of trusting extensions or Content-Type,
 * blocks executables/SVG/HTML XSS payloads, enforces 2 MB ceiling, and prevents path traversal.
 */

import crypto from 'node:crypto';
import path from 'node:path';

export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export class AttachmentValidationError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'AttachmentValidationError';
    this.statusCode = statusCode;
  }
}

export interface ValidatedAttachment {
  storageKey: string;
  originalFilename: string;
  detectedContentType: AllowedImageMime;
  fileSize: number;
  buffer: Buffer;
}

export function detectImageMimeByMagicBytes(buf: Buffer): AllowedImageMime | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // WEBP: "RIFF" <4 bytes> "WEBP"
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export function sanitizeAttachmentFilename(rawFilename: string): string {
  if (!rawFilename || typeof rawFilename !== 'string') {
    throw new AttachmentValidationError('Filename is required');
  }
  if (rawFilename.includes('\0') || rawFilename.includes('..') || rawFilename.includes('/') || rawFilename.includes('\\')) {
    throw new AttachmentValidationError('Invalid filename: path traversal characters are forbidden');
  }
  const base = path.basename(rawFilename).trim();
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  if (!safe || safe.startsWith('.')) {
    throw new AttachmentValidationError('Invalid attachment filename');
  }
  return safe;
}

const MIME_TO_EXT: Record<AllowedImageMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

const MIME_ALLOWED_EXTENSIONS: Record<AllowedImageMime, string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

export function validateBase64ImageAttachment(input: {
  filename: string;
  contentBase64: string;
}): ValidatedAttachment {
  const safeName = sanitizeAttachmentFilename(input.filename);

  const rawBase64 = input.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!rawBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(rawBase64)) {
    throw new AttachmentValidationError('Invalid base64 attachment payload');
  }

  // Quick pre-decode upper bound check (~4/3 expansion)
  if (rawBase64.length > Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 64) {
    throw new AttachmentValidationError('Attachment exceeds the 2 MB maximum size limit', 413);
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0) {
    throw new AttachmentValidationError('Empty attachment is not allowed');
  }
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new AttachmentValidationError('Attachment exceeds the 2 MB maximum size limit', 413);
  }

  const detectedContentType = detectImageMimeByMagicBytes(buffer);
  if (!detectedContentType) {
    throw new AttachmentValidationError(
      'Unsupported file content. Only verified PNG, JPEG, and WEBP images are permitted.'
    );
  }

  const lowerName = safeName.toLowerCase();
  const allowedExtensions = MIME_ALLOWED_EXTENSIONS[detectedContentType];
  if (!allowedExtensions.some((ext) => lowerName.endsWith(ext))) {
    throw new AttachmentValidationError(
      'Filename extension does not match verified image content type'
    );
  }

  const ext = MIME_TO_EXT[detectedContentType];
  const storageKey = `att_${crypto.randomUUID()}.${ext}`;

  return {
    storageKey,
    originalFilename: safeName,
    detectedContentType,
    fileSize: buffer.length,
    buffer,
  };
}
