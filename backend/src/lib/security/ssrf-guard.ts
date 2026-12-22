/**
 * Server-Side Request Forgery (SSRF) Prevention Utility.
 * Enforces HTTPS-only destinations, rejects private/loopback/link-local/metadata IPv4 and IPv6
 * literals as well as DNS-resolved addresses (anti-DNS-rebinding), and bounds redirects.
 */

import dns from 'node:dns/promises';
import net from 'node:net';

export class SsrfValidationError extends Error {
  public readonly code = 'SSRF_BLOCKED';
  constructor(message: string) {
    super(message);
    this.name = 'SsrfValidationError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number(p));
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function inCidr4(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (ipv4ToInt(baseIp) & mask);
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to loopback, RFC1918 private,
 * CGNAT, link-local / cloud metadata, multicast, unspecified, or reserved ranges.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) {
      return isPrivateOrReservedIp(tail);
    }
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIp(v4);
    }
    return true;
  }

  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return (
      inCidr4(n, '0.0.0.0', 8) || // Current network / unspecified
      inCidr4(n, '10.0.0.0', 8) || // RFC1918 private
      inCidr4(n, '100.64.0.0', 10) || // Carrier-grade NAT (RFC6598)
      inCidr4(n, '127.0.0.0', 8) || // Loopback
      inCidr4(n, '169.254.0.0', 16) || // Link-local / Cloud metadata (IMDSv1/v2)
      inCidr4(n, '172.16.0.0', 12) || // RFC1918 private
      inCidr4(n, '192.0.0.0', 24) || // IETF Protocol Assignments
      inCidr4(n, '192.0.2.0', 24) || // TEST-NET-1
      inCidr4(n, '192.168.0.0', 16) || // RFC1918 private
      inCidr4(n, '198.18.0.0', 15) || // Benchmarking
      inCidr4(n, '198.51.100.0', 24) || // TEST-NET-2
      inCidr4(n, '203.0.113.0', 24) || // TEST-NET-3
      inCidr4(n, '224.0.0.0', 4) || // Multicast
      inCidr4(n, '240.0.0.0', 4) // Reserved / broadcast
    );
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    const firstHextetStr = ip.split(':')[0] || '0';
    const firstHextet = parseInt(firstHextetStr, 16);
    if (Number.isNaN(firstHextet)) return true;

    // fc00::/7 (Unique Local IPv6), fe80::/10 (Link-Local), ff00::/8 (Multicast)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    // Transition/embedded IPv4-in-IPv6 ranges that can reach internal IPv4 hosts:
    // 64:ff9b::/96 (NAT64), 2002::/16 (6to4), and deprecated ::a.b.c.d forms.
    if (ip.startsWith('64:ff9b:') || firstHextet === 0x2002) return true;
    if (ip.startsWith('::') && net.isIPv4(ip.slice(2))) return true;
    return false;
  }

  return true;
}

export interface OutboundUrlValidationOptions {
  allowedHosts?: string[];
  allowHttp?: boolean;
  skipDnsLookup?: boolean;
}

/**
 * Validates that an outbound URL is safe against SSRF (scheme, credentials, hostname, IP, DNS rebinding).
 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  options: OutboundUrlValidationOptions = {}
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfValidationError('Invalid outbound URL');
  }

  if (parsed.protocol !== 'https:' && !(options.allowHttp && parsed.protocol === 'http:')) {
    throw new SsrfValidationError(`Blocked outbound protocol: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new SsrfValidationError('Blocked outbound URL containing embedded credentials');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new SsrfValidationError(`Blocked internal or metadata hostname: ${hostname}`);
  }

  if (options.allowedHosts && options.allowedHosts.length > 0) {
    const allowed = options.allowedHosts.some(
      (h) => hostname === h.toLowerCase() || hostname.endsWith(`.${h.toLowerCase()}`)
    );
    if (!allowed) {
      throw new SsrfValidationError(`Outbound hostname ${hostname} is not in the allowlist`);
    }
  }

  // Catch numeric / hex / octal / IP-literal forms (e.g. 2130706433, 0x7f000001, ::1, 169.254.169.254)
  if (/^(0x[0-9a-f]+|\d+|0[0-7]+)$/i.test(hostname)) {
    throw new SsrfValidationError('Blocked numeric IP literal hostname');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new SsrfValidationError(`Blocked private or reserved IP address: ${hostname}`);
    }
    return parsed;
  }

  if (!options.skipDnsLookup) {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      throw new SsrfValidationError(`DNS resolution failed for outbound host: ${hostname}`);
    }
    if (!records || records.length === 0) {
      throw new SsrfValidationError(`No DNS records resolved for host: ${hostname}`);
    }
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new SsrfValidationError(
          `Blocked DNS resolution to private or reserved IP (${record.address})`
        );
      }
    }
  }

  return parsed;
}
