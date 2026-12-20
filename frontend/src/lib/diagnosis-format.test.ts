import { describe, expect, it } from 'vitest';
import {
  buildDiagnosisMarkdownSummary,
  buildFixPrompt,
  countFlakySignatures,
  describeConfidence,
  maskSecretsForDisplay,
  normalizeConfidenceScore,
  resolveDiagnosisProvenance,
} from './diagnosis-format';

describe('diagnosis provenance and formatting', () => {
  it('maps AI, cached, fallback and unknown provenance honestly', () => {
    expect(resolveDiagnosisProvenance({ source: 'ai', model: 'groq/llama' }).key).toBe('ai');
    expect(resolveDiagnosisProvenance({ source: 'cache' }).label).toBe('Cached');
    expect(
      resolveDiagnosisProvenance({ provider: 'deterministic', isFallback: true }).key
    ).toBe('fallback');
    expect(resolveDiagnosisProvenance({}).key).toBe('unknown');
  });

  it('normalizes confidence scores from fractions or percentages', () => {
    expect(normalizeConfidenceScore(0.72)).toBe(72);
    expect(normalizeConfidenceScore(84)).toBe(84);
    expect(normalizeConfidenceScore(Number.NaN)).toBeNull();
    expect(describeConfidence({ level: 'medium', score: 0.7 }).display).toBe('medium · 70%');
    expect(describeConfidence(null).display).toBe('Confidence n/a');
  });

  it('counts unique high-flake signatures', () => {
    const count = countFlakySignatures(
      [
        { id: '1', signatureHash: 'a', flakinessScore: 65, rootCauseClues: 'x', createdAt: '' },
        { id: '2', signatureHash: 'a', flakinessScore: 40, rootCauseClues: 'x', createdAt: '' },
        { id: '3', signatureHash: 'b', flakinessScore: 60, rootCauseClues: 'y', createdAt: '' },
        { id: '4', signatureHash: 'c', flakinessScore: 10, rootCauseClues: 'z', createdAt: '' },
      ] as any,
      60
    );
    expect(count).toBe(2);
  });

  it('masks common credentials before display', () => {
    const masked = maskSecretsForDisplay(
      'AKIAABCDEFGHIJKLMNOP ghp_abcdefghijklmnopqrstuvwxyz0123456789 postgres://user:pass@db/app'
    );
    expect(masked).not.toContain('AKIAABCDEFGHIJKLMNOP');
    expect(masked).not.toContain('ghp_');
    expect(masked).not.toContain('user:pass');
  });

  it('builds structured fix prompts and markdown summaries', () => {
    const input = {
      title: 'build / typecheck',
      rootCause: 'Type error in auth route.',
      evidence: [
        { line_number: 42, content: 'error TS2345', explanation: 'Undefined user login.' },
      ],
      suggestedFix: 'Use req.user.login ?? unknown',
      reproCommand: 'npm run build',
      signatureHash: 'sha256:abc',
      provenanceLabel: 'Heuristic fallback (deterministic)',
      fallbackReason: 'No model available.',
      confidence: 'medium · 70%',
    };
    const prompt = buildFixPrompt(input);
    expect(prompt).toContain('Root cause:');
    expect(prompt).toContain('L42: error TS2345');
    expect(prompt).toContain('Fallback reason: No model available.');
    const markdown = buildDiagnosisMarkdownSummary(input);
    expect(markdown).toContain('## Hopper diagnosis: build / typecheck');
    expect(markdown).toContain('### Suggested fix');
    expect(markdown).toContain('```bash');
  });
});
