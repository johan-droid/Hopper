import zlib from 'node:zlib';
import { Request, Response, NextFunction } from 'express';

export type SupportedEncoding = 'br' | 'gzip';

export interface CompressionOptions {
  /** Minimum uncompressed byte size required before compressing a single-shot body. Default: 1024. */
  thresholdBytes?: number;
}

const DEFAULT_THRESHOLD_BYTES = 1024;
const COMPRESSIBLE_CONTENT_TYPE_RE =
  /^(?:text\/|application\/(?:json|javascript|ecmascript|xml|xhtml\+xml|x-javascript|problem\+json)|image\/svg\+xml)/i;

/**
 * Negotiate `Accept-Encoding` prioritizing Brotli (`br`) over Gzip (`gzip`),
 * respecting explicit `q=0` opt-outs and weights.
 */
export function negotiateCompressionEncoding(acceptEncodingHeader: string | string[] | undefined): SupportedEncoding | null {
  const raw = Array.isArray(acceptEncodingHeader)
    ? acceptEncodingHeader.join(',')
    : typeof acceptEncodingHeader === 'string'
      ? acceptEncodingHeader
      : '';
  if (!raw.trim()) return null;

  let brQ = 0;
  let gzipQ = 0;
  let wildcardQ = 0;

  for (const part of raw.split(',')) {
    const segments = part.trim().split(';').map((s) => s.trim().toLowerCase());
    const coding = segments[0];
    if (!coding) continue;

    let q = 1;
    for (let i = 1; i < segments.length; i++) {
      if (segments[i].startsWith('q=')) {
        const parsed = Number.parseFloat(segments[i].slice(2));
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          q = parsed;
        }
      }
    }

    if (coding === 'br') brQ = q;
    else if (coding === 'gzip') gzipQ = q;
    else if (coding === '*') wildcardQ = q;
  }

  const effectiveBr = brQ > 0 ? brQ : brQ === 0 && raw.toLowerCase().includes('br;q=0') ? 0 : wildcardQ;
  const effectiveGzip = gzipQ > 0 ? gzipQ : gzipQ === 0 && raw.toLowerCase().includes('gzip;q=0') ? 0 : wildcardQ;

  if (effectiveBr <= 0 && effectiveGzip <= 0) return null;
  if (effectiveBr >= effectiveGzip && effectiveBr > 0) return 'br';
  if (effectiveGzip > 0) return 'gzip';
  return null;
}

function isCompressibleResponse(req: Request, res: Response): boolean {
  if (req.method === 'HEAD') return false;
  if (res.statusCode === 204 || res.statusCode === 304) return false;
  if (res.getHeader('Content-Encoding')) return false;

  const cacheControl = String(res.getHeader('Cache-Control') || '');
  if (/\bno-transform\b/i.test(cacheControl)) return false;

  const contentType = String(res.getHeader('Content-Type') || '');
  if (!contentType) return false;
  const mime = contentType.split(';')[0].trim();
  return COMPRESSIBLE_CONTENT_TYPE_RE.test(mime);
}

function appendVaryAcceptEncoding(res: Response): void {
  const existing = res.getHeader('Vary');
  const existingStr = Array.isArray(existing) ? existing.join(', ') : String(existing || '');
  if (!/\baccept-encoding\b/i.test(existingStr)) {
    res.append('Vary', 'Accept-Encoding');
  }
}

function toBuffer(chunk: unknown, encoding?: BufferEncoding): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  if (typeof chunk === 'string') return Buffer.from(chunk, encoding || 'utf8');
  return Buffer.alloc(0);
}

/**
 * Built-in `node:zlib` Brotli (`br`) and Gzip (`gzip`) response compression middleware.
 * Uses zero external packages and only buffers small initial checks so streaming responses work safely.
 */
export function compressionMiddleware(options: CompressionOptions = {}) {
  const threshold = options.thresholdBytes ?? DEFAULT_THRESHOLD_BYTES;

  return (req: Request, res: Response, next: NextFunction): void => {
    const encoding = negotiateCompressionEncoding(req.headers['accept-encoding']);
    if (!encoding) {
      next();
      return;
    }

    appendVaryAcceptEncoding(res);

    const origWrite = res.write.bind(res) as (...args: any[]) => boolean;
    const origEnd = res.end.bind(res) as (...args: any[]) => Response;

    let stream: zlib.BrotliCompress | zlib.Gzip | null = null;
    let decided = false;
    let bypass = false;

    const ensureStream = (): zlib.BrotliCompress | zlib.Gzip | null => {
      if (decided) return stream;
      decided = true;

      if (!isCompressibleResponse(req, res)) {
        bypass = true;
        return null;
      }

      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', encoding);

      stream =
        encoding === 'br'
          ? zlib.createBrotliCompress({
              params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
              },
            })
          : zlib.createGzip({ level: 6 });

      stream.on('data', (compressedChunk: Buffer) => {
        origWrite(compressedChunk);
      });
      stream.on('end', () => {
        origEnd();
      });
      stream.on('error', () => {
        if (!res.writableEnded) origEnd();
      });

      return stream;
    };

    (res as any).write = function compressedWrite(
      chunk: unknown,
      encOrCb?: BufferEncoding | ((error?: Error | null) => void),
      cb?: (error?: Error | null) => void
    ): boolean {
      const textEncoding = typeof encOrCb === 'string' ? encOrCb : undefined;
      const callback = typeof encOrCb === 'function' ? encOrCb : cb;

      if (bypass) {
        return origWrite(chunk as any, encOrCb as any, cb as any);
      }

      const activeStream = ensureStream();
      if (!activeStream) {
        return origWrite(chunk as any, encOrCb as any, cb as any);
      }

      const buf = toBuffer(chunk, textEncoding);
      return activeStream.write(buf, callback);
    };

    (res as any).end = function compressedEnd(
      chunkOrCb?: unknown,
      encOrCb?: BufferEncoding | (() => void),
      cb?: () => void
    ): Response {
      const hasChunk = chunkOrCb !== undefined && typeof chunkOrCb !== 'function';
      const textEncoding = typeof encOrCb === 'string' ? encOrCb : undefined;
      const doneCb =
        typeof chunkOrCb === 'function'
          ? (chunkOrCb as () => void)
          : typeof encOrCb === 'function'
            ? encOrCb
            : cb;

      if (bypass) {
        return origEnd(chunkOrCb as any, encOrCb as any, cb as any);
      }

      // Single-shot optimization: inspect uncompressed byte size against threshold cleanly.
      if (!decided) {
        const buf = hasChunk ? toBuffer(chunkOrCb, textEncoding) : Buffer.alloc(0);
        if (buf.length < threshold || !isCompressibleResponse(req, res)) {
          decided = true;
          bypass = true;
          return origEnd(chunkOrCb as any, encOrCb as any, cb as any);
        }

        decided = true;
        const compressSync =
          encoding === 'br'
            ? zlib.brotliCompressSync(buf, {
                params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
              })
            : zlib.gzipSync(buf, { level: 6 });

        res.removeHeader('Content-Length');
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Content-Length', String(compressSync.length));
        return origEnd(compressSync, doneCb);
      }

      const activeStream = ensureStream();
      if (!activeStream) {
        return origEnd(chunkOrCb as any, encOrCb as any, cb as any);
      }

      if (doneCb) {
        res.once('finish', doneCb);
      }
      if (hasChunk) {
        activeStream.end(toBuffer(chunkOrCb, textEncoding));
      } else {
        activeStream.end();
      }
      return res;
    };

    next();
  };
}
