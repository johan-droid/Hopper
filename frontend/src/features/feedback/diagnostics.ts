/**
 * Privacy-Preserving Diagnostic Context Collector & Client Image File Validator.
 * Collects ONLY approved non-sensitive runtime metadata (appVersion, browser, OS,
 * current pathname, timestamp, workspaceId) — never tokens, cookies, headers,
 * env vars, query parameters, or screenshots.
 */

export const MAX_CLIENT_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const ALLOWED_CLIENT_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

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

export async function readImageAttachmentAsBase64(file: File): Promise<{
  filename: string;
  contentBase64: string;
  fileSize: number;
  mimeType: string;
}> {
  if (!ALLOWED_CLIENT_MIME_TYPES.has(file.type)) {
    throw new Error('Only PNG, JPEG, and WEBP image screenshots are supported.');
  }
  if (file.size <= 0 || file.size > MAX_CLIENT_ATTACHMENT_BYTES) {
    throw new Error('Screenshot must be between 1 byte and 2 MB.');
  }
  if (file.name.includes('/') || file.name.includes('\\') || file.name.includes('..')) {
    throw new Error('Filename contains invalid path characters.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });

  const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
  return {
    filename: file.name.slice(0, 160),
    contentBase64: base64,
    fileSize: file.size,
    mimeType: file.type,
  };
}
