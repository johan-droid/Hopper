import { DiagnosisOutputSchema, type DiagnosisOutput } from '../diagnose.js';

export function extractAndParseJson(raw: string): unknown {
  if (!raw || typeof raw !== 'string') throw new Error('Empty or non-string response received from AI model');
  let content = raw.trim();
  const fenced = content.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) content = fenced[1].trim();
  return JSON.parse(content) as unknown;
}

export function parseAndGroundDiagnosis(raw: string, inputLog: string): DiagnosisOutput {
  return verifyDiagnosisGrounding(DiagnosisOutputSchema.parse(extractAndParseJson(raw)), inputLog);
}

export function verifyDiagnosisGrounding(output: DiagnosisOutput, inputLog: string): DiagnosisOutput {
  const source = inputLog.split(/\r?\n/).map((line) => line.replace(/^\[L\d+\]\s*/, '').trim()).filter(Boolean);
  const verified = output.relevant_log_lines.every((citation) => {
    const cited = citation.content.trim();
    if (!cited) return false;
    return source.some((line) => line.includes(cited) || (line.length >= 6 && cited.includes(line)));
  });
  output.grounding_verified = verified;
  if (!verified) {
    output.confidence = { ...output.confidence, level: 'low', score: Math.min(output.confidence.score, 20), reasoning: `${output.confidence.reasoning} Evidence citations did not match the supplied log slice.` };
    output.uncertainty_warnings.push('One or more cited evidence lines were not found in the supplied log slice.');
  }
  return DiagnosisOutputSchema.parse(output);
}
