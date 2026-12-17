/**
 * Output Validator & Schema Guard (Hopper AI Orchestration Layer).
 *
 * Enforces strict verification on all AI-synthesized outputs:
 * 1. Zod schema validation against authoritative DiagnosisOutputSchema
 * 2. Grounded evidence checks shared with Batch 1 grounding-validator
 * 3. Log line-number bounds sanity checks against actual snippet markers
 * 4. Bounded 1-attempt repair loop for slightly malformed JSON
 */

import { z } from 'zod';
import {
  DiagnosisOutputSchema,
  type DiagnosisOutput,
} from '../../diagnose.js';
import { extractJson } from '../contracts.js';
import { verifyDiagnosisGrounding } from '../../diagnosis/grounding-validator.js';

export interface ValidationResult {
  readonly isValid: boolean;
  readonly validatedData: DiagnosisOutput | null;
  readonly errors: string[];
  readonly requiresRepair: boolean;
  readonly rawText?: string;
}

export class OutputValidator {
  /**
   * Validates raw model output against the authoritative diagnosis contract.
   * Also verifies that cited log line numbers exist in the provided sliced log
   * and that cited evidence matches the supplied snippet.
   */
  static validateDiagnosisOutput(
    rawOutput: string | unknown,
    slicedLogSnippet?: string
  ): ValidationResult {
    let parsed: unknown;
    const rawText = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);

    if (typeof rawOutput === 'string') {
      try {
        parsed = extractJson(rawOutput);
      } catch (err) {
        return {
          isValid: false,
          validatedData: null,
          errors: [`JSON parse error: ${err instanceof Error ? err.message : String(err)}`],
          requiresRepair: true,
          rawText,
        };
      }
    } else {
      parsed = rawOutput;
    }

    const parseResult = DiagnosisOutputSchema.safeParse(parsed);
    if (!parseResult.success) {
      const errorMessages = parseResult.error.issues.map(
        (e: z.ZodIssue) => `${e.path.join('.')}: ${e.message}`
      );
      return {
        isValid: false,
        validatedData: null,
        errors: errorMessages,
        requiresRepair: true,
        rawText,
      };
    }

    const diagnosis = parseResult.data;
    const errors: string[] = [];

    // Evidence line grounding verification against the actual log snippet.
    if (slicedLogSnippet && slicedLogSnippet.trim().length > 0) {
      const logLines = slicedLogSnippet.split('\n').filter((line) => line.trim().length > 0);
      const markers = [...slicedLogSnippet.matchAll(/\[L(\d+)\]/g)].map((m) => Number(m[1]));
      const markerSet = new Set(markers);
      const maxLine = markers.length > 0 ? Math.max(...markers) : logLines.length;
      for (const line of diagnosis.relevant_log_lines) {
        const inBounds =
          markers.length > 0
            ? markerSet.has(line.line_number)
            : line.line_number >= 1 && line.line_number <= logLines.length;
        if (!inBounds) {
          errors.push(
            `Relevant line number ${line.line_number} is out of bounds for the provided snippet (max ${maxLine}).`
          );
        }
      }

      // Single grounding implementation shared with Batch 1 diagnosis pipeline.
      const grounded = verifyDiagnosisGrounding(diagnosis, slicedLogSnippet);
      if (!grounded.grounding_verified) {
        errors.push('Evidence grounding failed: one or more cited log lines do not match the supplied snippet.');
      }
    }

    const valid = errors.length === 0;
    return {
      isValid: valid,
      validatedData: valid ? diagnosis : null,
      errors,
      requiresRepair: !valid,
      rawText,
    };
  }
}
