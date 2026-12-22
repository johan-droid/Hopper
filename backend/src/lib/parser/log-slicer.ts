/**
 * Log Slicer: Extracts a high-signal 15-45 line context window around the actual failure anchor.
 * GitHub Actions logs frequently exceed 20MB-100MB; this algorithm operates in O(1) CPU/memory bounds.
 */

import { stripAnsiAndRunnerNoise } from './ansi-stripper.js';
import { scrubSecrets } from './secret-scrubber.js';

export interface HighlightedLine {
  lineNo: number;
  text: string;
  isErrorAnchor: boolean;
}

export interface SlicedLogResult {
  cleanedSnippet: string;
  highlightedLines: HighlightedLine[];
  detectedExitCode: number | null;
  detectedTestIdentifier: string | null;
  detectedFramework: 'jest' | 'vitest' | 'pytest' | 'go' | 'rspec' | 'cargo' | 'playwright' | 'generic';
}

// High-signal error anchor patterns across languages & test runners
export const ERROR_ANCHOR_PATTERNS: RegExp[] = [
  /^\s*●\s+(.+)$/,                                 // Jest / Vitest test failure header
  /^\s*FAIL\s+([^\s]+\.(?:test|spec)\.[jt]sx?)/,   // Jest / Vitest / Playwright suite fail
  /^_{3,}\s+(.+?)\s+_{3,}$/,                       // Pytest failure section header
  /^E\s+(AssertionError|.*Error|.*Exception):/,    // Pytest assertion line
  /^--- FAIL:\s+([^\s]+)\s+\(/,                    // Go test failure
  /^thread '([^']+)' panicked at/,                 // Rust / Cargo panic
  /^\s*\d+\)\s+(.+?)\s+FAILED$/,                   // RSpec / Cypress failure
  /##\[error\](.+)$/,                              // GitHub Actions explicit step error
  /(?:FATAL|Error|Exception|panic|Segmentation fault|Out of memory|Killed|ELIFECYCLE|ERR!)(?:\b|:)/i,
  /Process completed with exit code (\d+)/i,
];

export function sliceFailedStepLog(rawLog: string, maxLines = 45): SlicedLogResult {
  // Bound work, but preserve a useful head window as well as the tail. The
  // first compiler/test failure is often hundreds of lines before teardown.
  const boundedRaw = rawLog.length > 600_000
    ? `${rawLog.slice(0, 150_000)}\n[... middle of CI log omitted ...]\n${rawLog.slice(-450_000)}`
    : rawLog;

  const cleanText = scrubSecrets(stripAnsiAndRunnerNoise(boundedRaw));

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);

  let detectedExitCode: number | null = null;
  let detectedTestIdentifier: string | null = null;
  let detectedFramework: SlicedLogResult['detectedFramework'] = 'generic';
  const anchorIndices: number[] = [];

  // Exit summaries commonly appear after test and compiler anchors; scan them
  // independently so the anchor cap cannot hide the process result.
  for (const line of lines) {
    const exitMatch = line.match(/(?:Process completed with )?exit code(?: of)?\s+(\d+)/i);
    if (exitMatch) detectedExitCode = Number.parseInt(exitMatch[1], 10);
  }

  // Scan from the top and retain the earliest meaningful failure anchors.
  // Cleanup and process-summary lines are retained separately as tail context.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Detect framework & test identifier
    const jestMatch = line.match(/^\s*●\s+(.+)$/);
    if (jestMatch && !detectedTestIdentifier) {
      detectedTestIdentifier = jestMatch[1].trim();
      detectedFramework = 'jest';
    }

    const pytestMatch = line.match(/^FAILED\s+([^\s]+::[^\s]+)/);
    if (pytestMatch && !detectedTestIdentifier) {
      detectedTestIdentifier = pytestMatch[1].trim();
      detectedFramework = 'pytest';
    }

    const goMatch = line.match(/^--- FAIL:\s+([^\s]+)/);
    if (goMatch && !detectedTestIdentifier) {
      detectedTestIdentifier = goMatch[1].trim();
      detectedFramework = 'go';
    }

    const cargoMatch = line.match(/^thread '([^']+)' panicked at/);
    if (cargoMatch && !detectedTestIdentifier) {
      detectedTestIdentifier = cargoMatch[1].trim();
      detectedFramework = 'cargo';
    } else if (/^error\[E\d{4}\]:/.test(line) && detectedFramework === 'generic') {
      detectedFramework = 'cargo';
    }

    if (/Test timeout of \d+ms exceeded/.test(line) && detectedFramework === 'generic') {
      detectedFramework = 'playwright';
    }

    if (ERROR_ANCHOR_PATTERNS.some((rx) => rx.test(line))) {
      anchorIndices.push(i);
      if (anchorIndices.length >= 3) break; // Capture up to 3 primary error clusters
    }
  }

  // Reserve the final 8 lines FIRST so anchor windows cannot push exit summaries past maxLines.
  const tailBudget = Math.min(8, Math.max(0, maxLines));
  const tailStart = Math.max(0, lines.length - tailBudget);
  const selectedLineNumbers = new Set<number>();
  const anchorSet = new Set<number>(anchorIndices);

  for (let idx = tailStart; idx < lines.length; idx++) {
    selectedLineNumbers.add(idx);
  }

  if (anchorIndices.length > 0) {
    for (const anchorIdx of anchorIndices) {
      const start = Math.max(0, anchorIdx - 12);
      const end = Math.min(lines.length - 1, anchorIdx + 10);
      for (let idx = start; idx <= end; idx++) {
        if (selectedLineNumbers.size >= maxLines) break;
        selectedLineNumbers.add(idx);
      }
      if (selectedLineNumbers.size >= maxLines) break;
    }
  }

  let sortedIndices = Array.from(selectedLineNumbers).sort((a, b) => a - b);

  // If there were no explicit anchors and we only grabbed tail lines on a long log,
  // fill remaining capacity with head context.
  if (anchorIndices.length === 0 && lines.length > tailBudget && maxLines > tailBudget) {
    const headCount = Math.min(Math.ceil(maxLines / 3), lines.length - tailBudget, maxLines - selectedLineNumbers.size);
    for (let i = 0; i < headCount; i++) {
      selectedLineNumbers.add(i);
    }
    const remaining = maxLines - selectedLineNumbers.size;
    for (let idx = Math.max(0, tailStart - remaining); idx < tailStart; idx++) {
      selectedLineNumbers.add(idx);
    }
    sortedIndices = Array.from(selectedLineNumbers).sort((a, b) => a - b);
  }

  const highlightedLines: HighlightedLine[] = sortedIndices.map((idx) => ({
    lineNo: idx + 1,
    text: lines[idx].slice(0, 500), // Bound output even for minified single-line dumps
    isErrorAnchor: anchorSet.has(idx),
  }));

  return {
    cleanedSnippet: highlightedLines.map((l) => `[L${l.lineNo}] ${l.text}`).join('\n').slice(0, 24_000),
    highlightedLines,
    detectedExitCode,
    detectedTestIdentifier,
    detectedFramework,
  };
}
