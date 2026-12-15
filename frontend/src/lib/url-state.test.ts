import { describe, it, expect } from 'vitest';
import { parseEnumParam, parsePositivePage, patchSearchParams } from './url-state';

describe('url-state helpers', () => {
  it('parses valid positive pages and falls back to 1 for invalid input', () => {
    expect(parsePositivePage('3')).toBe(3);
    expect(parsePositivePage('0')).toBe(1);
    expect(parsePositivePage('-5')).toBe(1);
    expect(parsePositivePage('abc')).toBe(1);
    expect(parsePositivePage(null)).toBe(1);
  });

  it('validates enum query parameters against allowlists', () => {
    expect(parseEnumParam('7d', ['24h', '7d', '30d', 'all'] as const, '30d')).toBe('7d');
    expect(parseEnumParam('malicious', ['24h', '7d', '30d', 'all'] as const, '30d')).toBe('30d');
    expect(parseEnumParam(null, ['asc', 'desc'] as const, 'asc')).toBe('asc');
  });

  it('patches search params and omits default or empty values', () => {
    const initial = new URLSearchParams('q=auth&range=7d&page=2');
    const updated = patchSearchParams(
      initial,
      { q: '', range: '30d', page: 1, status: 'failed' },
      { q: '', range: '30d', status: 'all', page: 1 }
    );
    expect(updated.toString()).toBe('status=failed');
  });
});
