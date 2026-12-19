/** Small pure cache-selection helpers; persistence remains owned by the repository layer. */
export interface DiagnosisCacheCandidate<T> {
  value: T;
  signatureHash: string;
  /** Tenant/repository boundary that owns this cached diagnosis. */
  scopeKey?: string;
  similarity?: number;
  lastSeenAt?: Date | string | null;
}

export function resolveDiagnosisCache<T>(input: {
  signatureHash: string;
  /** Required tenant/repository boundary; candidates from another scope are never returned. */
  scopeKey?: string;
  exact?: DiagnosisCacheCandidate<T> | null;
  similar?: readonly DiagnosisCacheCandidate<T>[];
  now?: number;
  ttlMs?: number;
  minimumSimilarity?: number;
}): DiagnosisCacheCandidate<T> | null {
  const now = input.now ?? Date.now();
  const ttl = input.ttlMs ?? 6 * 60 * 60 * 1000;
  const sameScope = (candidate: DiagnosisCacheCandidate<T> | null | undefined) =>
    Boolean(candidate) && input.scopeKey !== undefined && candidate!.scopeKey === input.scopeKey;
  const fresh = (candidate: DiagnosisCacheCandidate<T>) => {
    const seen = candidate.lastSeenAt ? new Date(candidate.lastSeenAt).getTime() : 0;
    return Number.isFinite(seen) && now - seen <= ttl;
  };
  if (input.exact && sameScope(input.exact) && input.exact.signatureHash === input.signatureHash && fresh(input.exact)) return input.exact;
  return (input.similar ?? []).find((candidate) => sameScope(candidate) && fresh(candidate) && (candidate.similarity ?? 0) >= (input.minimumSimilarity ?? 0.92)) ?? null;
}
