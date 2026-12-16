import { describe, it, expect } from 'vitest';
import { computeFailureSignature } from '../src/lib/parser/fingerprinter.js';

describe('Failure Fingerprinter & Normalizer (Cloud Moat)', () => {
  it('should generate identical SHA-256 hash despite different line numbers or memory addresses', () => {
    const log1 = `AssertionError: at auth.ts:142:18 [pointer 0x7ffd98ab12] duration 4500ms uuid 123e4567-e89b-12d3-a456-426614174000`;
    const log2 = `AssertionError: at auth.ts:199:25 [pointer 0x55ff11cc33] duration 2100ms uuid 987fcdeb-51a2-43d7-9012-3456789abcde`;

    const sig1 = computeFailureSignature('unit-tests', 'run tests', 'auth.spec.ts', log1);
    const sig2 = computeFailureSignature('unit-tests', 'run tests', 'auth.spec.ts', log2);

    expect(sig1.signatureHash).toBe(sig2.signatureHash);
    expect(sig1.normalizedTemplate).toBe(sig2.normalizedTemplate);
  });

  it('should produce 64-character hex SHA-256 strings', () => {
    const sig = computeFailureSignature('job', 'step', 'test', 'Error: connection timed out');
    expect(sig.signatureHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should extract top normalized stack frames and compute structural frame hash', () => {
    const logWithStack = `
      Error: assertion error
        at verifyToken (/app/src/auth/jwt.ts:42:15)
        at runAuth (/app/src/auth/runner.ts:10:5)
    `;
    const sig = computeFailureSignature('test', 'run', 'auth.spec.ts', logWithStack, {
      category: 'test_assertion',
      exitCode: 1,
    });

    expect(sig.topFrames).toEqual(['jwt.ts#verifyToken', 'runner.ts#runAuth']);
    expect(sig.structuralHash).toBeDefined();
    expect(sig.structuralHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('normalizes pytest runner volatility while preserving distinct assertion failures', () => {
    const a = '[L1] 2026-12-17T01:00:00Z\n[L2] File "/home/runner/work/app/app/tests/test_api.py", line 44, in test_api\n[L3] AssertionError: expected 200 got 500 uuid 123e4567-e89b-12d3-a456-426614174000 took 42ms';
    const b = '[L1] 2026-12-18T11:30:00Z\n[L2] File "/home/runner/work/app/app/tests/test_api.py", line 91, in test_api\n[L3] AssertionError: expected 200 got 500 uuid 987fcdeb-51a2-43d7-9012-3456789abcde took 91ms';
    expect(computeFailureSignature('pytest', 'unit', 'test_api', a).signatureHash)
      .toBe(computeFailureSignature('pytest', 'unit', 'test_api', b).signatureHash);
    expect(computeFailureSignature('pytest', 'unit', 'test_api', a).signatureHash)
      .not.toBe(computeFailureSignature('pytest', 'unit', 'test_api', a.replace('got 500', 'got 403')).signatureHash);
  });
});
