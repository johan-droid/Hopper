/** Small pure cache-selection helpers; persistence remains owned by the repository layer. */
export interface DiagnosisCacheCandidate<T> {
  value: T;
  signatureHash: string;
  similarity?: number;
  lastSeenAt?: Date | string | null;
}

export function resolveDiagnosisCache<T>(input: {
  signatureHash: string;
  exact?: DiagnosisCacheCandidate<T> | null;
  similar?: readonly DiagnosisCacheCandidate<T>[];
  now?: number;
  ttlMs?: number;
  minimumSimilarity?: number;
}): DiagnosisCacheCandidate<T> | null {
  const now = input.now ?? Date.now();
  const ttl = input.ttlMs ?? 6 * 60 * 60 * 1000;
  const fresh = (candidate: DiagnosisCacheCandidate<T>) => {
    const seen = candidate.lastSeenAt ? new Date(candidate.lastSeenAt).getTime() : 0;
    return Number.isFinite(seen) && now - seen <= ttl;
  };
  if (input.exact?.signatureHash === input.signatureHash && fresh(input.exact)) return input.exact;
  return (input.similar ?? []).find((candidate) => fresh(candidate) && (candidate.similarity ?? 0) >= (input.minimumSimilarity ?? 0.92)) ?? null;
}
