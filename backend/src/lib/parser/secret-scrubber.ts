/**
 * Secret Scrubber: Zero-leakage guarantee before LLM transmission or database storage.
 * Scrubs tokens, private keys, cloud credentials, database URLs, and bearer tokens.
 */

export interface SecretPattern {
  name: string;
  pattern: RegExp;
  replacement: string;
}

export const SECRET_PATTERNS: SecretPattern[] = [
  {
    name: 'GitHub Fine-Grained Token',
    pattern: /\b(github_pat_[A-Za-z0-9_]{20,255})\b/g,
    replacement: '[REDACTED_GITHUB_TOKEN]',
  },
  {
    name: 'GitHub Personal/OAuth/App Token',
    pattern: /\b(gh[pousr]_[A-Za-z0-9_]{20,255})\b/g,
    replacement: '[REDACTED_GITHUB_TOKEN]',
  },
  {
    name: 'Slack Token',
    pattern: /\b(xox[baprs]-[0-9A-Za-z-]{10,255})\b/g,
    replacement: '[REDACTED_SLACK_TOKEN]',
  },
  {
    name: 'Google API Key',
    pattern: /\b(AIza[0-9A-Za-z_-]{35})\b/g,
    replacement: '[REDACTED_GOOGLE_API_KEY]',
  },
  {
    name: 'Anthropic API Key',
    pattern: /(sk-ant-[A-Za-z0-9\-_]{16,})/g,
    replacement: '[REDACTED_ANTHROPIC_KEY]',
  },
  {
    name: 'OpenAI API Key',
    pattern: /\b(sk-(?:proj-|svcacct-)?[A-Za-z0-9\-_]{20,})\b/g,
    replacement: '[REDACTED_API_KEY]',
  },
  {
    name: 'Groq API Key',
    pattern: /\b(gsk_[A-Za-z0-9]{20,255})\b/g,
    replacement: '[REDACTED_GROQ_KEY]',
  },
  {
    name: 'NVIDIA NIM API Key',
    pattern: /\b(nvapi-[A-Za-z0-9_-]{20,255})\b/g,
    replacement: '[REDACTED_NVIDIA_KEY]',
  },
  {
    name: 'npm Auth Token',
    pattern: /\b(npm_[A-Za-z0-9]{20,255})\b/g,
    replacement: '[REDACTED_NPM_TOKEN]',
  },
  {
    name: 'AWS Access Key ID',
    pattern: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g,
    replacement: '[REDACTED_AWS_KEY]',
  },
  {
    name: 'RSA / EC / OpenSSH Private Key Block',
    // Bounded body prevents pathological scans when a BEGIN marker has no END.
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,32768}?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/g,
    replacement: '[REDACTED_PRIVATE_KEY]',
  },
  {
    name: 'Truncated Private Key Block (Missing END Marker)',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,32768}$/g,
    replacement: '[REDACTED_PRIVATE_KEY_TRUNCATED]',
  },
  {
    name: 'Database Connection URI with Credentials',
    pattern: /(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s"']+/gi,
    replacement: '$1://[REDACTED_DB_URI]',
  },
  {
    name: 'HTTP Service URI with Embedded Credentials',
    pattern: /\b(https?):\/\/[^\s/@:]+:[^\s/@]+@[^\s"']+/gi,
    replacement: '$1://[REDACTED_URI_CREDENTIALS]',
  },
  {
    name: 'JWT Compact Token',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g,
    replacement: '[REDACTED_JWT]',
  },
  {
    name: 'Bearer Token / JWT',
    pattern: /(Bearer\s+[A-Za-z0-9\-._~+/]+=*)/gi,
    replacement: 'Bearer [REDACTED_JWT]',
  },
  {
    name: 'Authorization Header Credential',
    pattern: /(\bAuthorization\s*:\s*(?:Basic|Token|ApiKey|HMAC-SHA256|Digest)\s+)[^\s\r\n"']+/gi,
    replacement: '$1[REDACTED_AUTH_CREDENTIAL]',
  },
  {
    name: 'API Key Header Credential',
    pattern: /(\b(?:x-api-key|api-key|x-auth-token)\s*:\s*)[^\s\r\n"']+/gi,
    replacement: '$1[REDACTED_AUTH_CREDENTIAL]',
  },
  {
    name: 'HTTP Cookie Header Credential',
    pattern: /(\b(?:set-)?cookie\s*:\s*)[^\r\n]+/gi,
    replacement: '$1[REDACTED_COOKIE]',
  },
];

const ENV_SECRET_ASSIGNMENT =
  /\b([A-Za-z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY|AUTH_KEY|CLIENT_SECRET|SECRET_KEY|SERVICE_ROLE_KEY))\s*([=:])\s*(?!\[REDACTED)(?:"([^"\r\n]{4,})"|'([^'\r\n]{4,})'|([^\s"'\r\n,;]{4,}))/gi;

const HARMLESS_ENV_VALUES = new Set(['true', 'false', 'null', 'undefined', 'none', 'disabled', 'empty']);

export function scrubSecrets(input: string): string {
  if (!input) return input;
  // All expressions below are bounded repetitions or delimiter scans (no
  // nested ambiguous quantifiers). Cap work per call and per line before them.
  const boundedInput = input.slice(0, 2_000_000);
  const boundedLines = boundedInput.split(/\r?\n/).map((line) =>
    line.length > 64_000 ? `${line.slice(0, 64_000)} [LINE_TRUNCATED]` : line
  ).join('\n');
  let scrubbed = boundedLines;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    scrubbed = scrubbed.replace(pattern, replacement);
  }
  scrubbed = scrubbed.replace(
    ENV_SECRET_ASSIGNMENT,
    (match, key: string, sep: string, dq?: string, sq?: string, bare?: string) => {
      const val = (dq ?? sq ?? bare ?? '').trim();
      if (!val || HARMLESS_ENV_VALUES.has(val.toLowerCase()) || /^<[^>]+>$/.test(val)) {
        return match;
      }
      return `${key}${sep}[REDACTED_SECRET]`;
    }
  );
  // AWS secret keys are arbitrary strings; only redact them when emitted under
  // an AWS secret-key variable name, since the value has no recognizable form.
  scrubbed = scrubbed.replace(/\b(AWS_SECRET_ACCESS_KEY|AWS_SECRET_KEY)\s*([=:])\s*(?!\[REDACTED)([^\s,;]{4,})/gi, '$1$2[REDACTED_SECRET]');
  return scrubbed;
}
