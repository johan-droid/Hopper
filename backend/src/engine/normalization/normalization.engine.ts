/**
 * B2. Normalization Engine — Log Slicing & Secret Scrubbing.
 * Responsibilities:
 * - Convert chaotic console logs into structured, normalized evidence frames.
 * - Strip ANSI color codes and non-printable control sequences.
 * - Scrub credentials, JWT tokens, cloud keys, and connection strings.
 * - Extract test identifiers, exit codes, and targeted error windows.
 * - Preserve exact line numbers and source citations without hallucination.
 */

import { normalizeFailureLog } from '../../lib/parser/ci-log-pipeline.js';
import { HighlightedLine } from '../../lib/parser/log-slicer.js';
import { NormalizedEvidence } from '../types.js';

export class NormalizationEngine {
  /**
   * Normalizes raw log output into scrubbed, framed failure evidence.
   */
  normalizeLogOutput(rawLog: string): NormalizedEvidence {
    if (!rawLog || typeof rawLog !== 'string') {
      return {
        cleanedSnippet: '',
        detectedTestIdentifier: null,
        detectedExitCode: null,
        highlightedLines: [],
        scrubbedSecretCount: 0,
      };
    }

    const normalized = normalizeFailureLog(rawLog, 'normalization', 'normalization');
    const sliced = normalized.sliced;
    const rawMarkers = (rawLog.match(/\[REDACTED_[A-Z_]+\]/g) || []).length;
    const scrubbedMarkers = (normalized.scrubbed.match(/\[REDACTED_[A-Z_]+\]/g) || []).length;

    return {
      cleanedSnippet: sliced.cleanedSnippet,
      detectedTestIdentifier: sliced.detectedTestIdentifier,
      detectedExitCode: sliced.detectedExitCode,
      detectedFramework: sliced.detectedFramework,
      highlightedLines: sliced.highlightedLines.map((l: HighlightedLine) => ({
        lineNo: l.lineNo,
        text: l.text,
        isError: l.isErrorAnchor,
      })),
      scrubbedSecretCount: Math.max(0, scrubbedMarkers - rawMarkers),
    };
  }
}
