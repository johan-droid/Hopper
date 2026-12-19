/**
 * Privacy-Preserving Diagnostic Context Collector & Client Image File Validator.
 * Collects ONLY approved non-sensitive runtime metadata (appVersion, browser, OS,
 * current pathname, timestamp, workspaceId) — never tokens, cookies, headers,
 * env vars, query parameters, or screenshots.
 */

export const MAX_CLIENT_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const ALLOWED_CLIENT_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MIME_ALLOWED_EXTENSIONS: Record<string, string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

export function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(dot).toLowerCase() : '';
}

/** Keeps the original extension while bounding long filenames to 160 chars. */
export function preserveFilenameExtension(filename: string, maxLength = 160): string {
  if (filename.length <= maxLength) return filename;
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) return filename.slice(0, maxLength);
  const extension = filename.slice(dot);
  const baseBudget = Math.max(1, maxLength - extension.length);
  return `${filename.slice(0, baseBudget)}${extension}`;
}

export interface SafeDiagnosticContext {
  appVersion: string;
  browser: string;
  os: string;
  route: string;
  timestamp: string;
  workspaceId?: string | null;
}

function summarizeBrowser(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  if (ua.includes('Firefox/')) {
    const m = ua.match(/Firefox\/([\d.]+)/);
    return m ? `Firefox ${m[1]}` : 'Firefox';
  }
  if (ua.includes('Edg/')) {
    const m = ua.match(/Edg\/([\d.]+)/);
    return m ? `Edge ${m[1]}` : 'Edge';
  }
  if (ua.includes('Chrome/')) {
    const m = ua.match(/Chrome\/([\d.]+)/);
    return m ? `Chrome ${m[1]}` : 'Chrome';
  }
  if (ua.includes('Safari/') && !ua.includes('Chrome/')) {
    const m = ua.match(/Version\/([\d.]+)/);
    return m ? `Safari ${m[1]}` : 'Safari';
  }
  return 'Web Browser';
}

function summarizeOs(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  if (ua.includes('Linux') && !ua.includes('Android')) return 'Linux';
  if (ua.includes('Mac OS X')) return 'macOS';
  if (ua.includes('Windows')) return 'Windows';
  if (ua.includes('Android')) return 'Android';
  if (ua.includes('iPhone') || ua.includes('iPad')) return 'iOS';
  return 'Unknown OS';
}

export function collectSafeDiagnosticContext(workspaceId?: string | null): SafeDiagnosticContext {
  const route =
    typeof window !== 'undefined' ? window.location.pathname.slice(0, 200) : '/';
  return {
    appVersion: '1.0.0',
    browser: summarizeBrowser().slice(0, 100),
    os: summarizeOs().slice(0, 100),
    route,
    timestamp: new Date().toISOString(),
    ...(workspaceId ? { workspaceId } : {}),
  };
}

/** Returns a user-facing error, or null when the attachment passes client checks. */
export function validateImageAttachmentFile(file: File): string | null {
  if (!ALLOWED_CLIENT_MIME_TYPES.has(file.type)) {
    return 'Only PNG, JPEG, and WEBP image screenshots are supported.';
  }
  const extension = getFileExtension(file.name);
  if (!ALLOWED_IMAGE_EXTENSIONS.has(extension)) {
    return 'File extension must be .png, .jpg, .jpeg, or .webp.';
  }
  if (!MIME_ALLOWED_EXTENSIONS[file.type]?.includes(extension)) {
    return 'File extension must match the image type (PNG, JPEG, or WEBP).';
  }
  if (file.size <= 0 || file.size > MAX_CLIENT_ATTACHMENT_BYTES) {
    return 'Screenshot must be between 1 byte and 2 MB.';
  }
  if (file.name.includes('/') || file.name.includes('\\') || file.name.includes('..')) {
    return 'Filename contains invalid path characters.';
  }
  return null;
}

export async function readImageAttachmentAsBase64(file: File): Promise<{
  filename: string;
  contentBase64: string;
  fileSize: number;
  mimeType: string;
}> {
  const validationError = validateImageAttachmentFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });

  const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
  return {
    filename: preserveFilenameExtension(file.name),
    contentBase64: base64,
    fileSize: file.size,
    mimeType: file.type,
  };
}
