import { afterEach, describe, expect, it } from 'vitest';
import { NormalizationEngine } from '../src/engine/normalization/normalization.engine.js';
import { DiagnosisEngine } from '../src/engine/diagnosis/diagnosis.engine.js';
import { IntelligenceEngine } from '../src/engine/intelligence/intelligence.engine.js';

const previousProvider = process.env.AI_PROVIDER;
afterEach(() => { if (previousProvider === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = previousProvider; });

describe('Batch 1 engine stages', () => {
  it('normalizes and recognizes Docker exit 137 evidence', () => {
    const evidence = new NormalizationEngine().normalizeLogOutput('Killed\nProcess completed with exit code 137');
    expect(evidence.detectedExitCode).toBe(137);
    expect(evidence.cleanedSnippet).toContain('Killed');
  });

  it('returns a structured deterministic diagnosis through DiagnosisEngine', async () => {
    process.env.AI_PROVIDER = 'deterministic';
    const evidence = new NormalizationEngine().normalizeLogOutput('AssertionError: expected true to equal false');
    const diagnosis = await new DiagnosisEngine().diagnose({
      workflowName: 'CI', jobName: 'test', stepName: 'unit', commitSha: 'abcdef0123456789', evidence,
      context: { org: { id: 'org-1', login: 'example' }, repo: { id: 'repo-1', fullName: 'example/repo', defaultBranch: 'main', isMainBranch: true }, modifiedFiles: [], priorCommitFailuresCount: 0 },
      flakinessScore: 2, historicalStats: { totalOccurrences: 1, uniquePrsAffected: 1, sameShaRetryPasses: 0 },
    });
    expect(diagnosis.error_category).toBe('test_assertion');
    expect(diagnosis.relevant_log_lines.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps IntelligenceEngine first occurrences isolated by repo/job/step signature', async () => {
    process.env.AI_PROVIDER = 'mock';
    const row = {
      id: 'sig-1', signature_hash: 'a'.repeat(64), test_identifier: 'unit', total_occurrences: 1,
      same_sha_retry_passes: 0, unique_prs_affected: 1, main_branch_occurrences: 0,
      cached_root_cause: null, cached_next_check: null, last_seen_at: new Date(), error_category: 'test_assertion',
    };
    const repo = {
      findByHash: async () => null,
      findSimilarByEmbedding: async () => [],
      upsert: async () => row,
    } as unknown as ConstructorParameters<typeof IntelligenceEngine>[0];
    const result = await new IntelligenceEngine(repo).correlateFailure({
      repoId: 'repo-1', workflowName: 'CI', jobName: 'unit', stepName: 'test',
      evidence: { cleanedSnippet: 'AssertionError: expected 1 to equal 2', detectedTestIdentifier: 'testA', detectedExitCode: 1, highlightedLines: [], scrubbedSecretCount: 0 },
      isMainBranch: false, modifiedFiles: [],
    });
    expect(result.intelligence.flakinessClassification).toBe('insufficient_data');
  });
});
