import { z } from 'zod';
import { ApiError } from './error-handler.js';

export interface PaginationParams {
  limit: number;
  offset: number;
  requested: boolean;
}

export interface PaginationMeta {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
});

/**
 * Parses optional `?limit=&offset=` pagination query parameters consistently.
 * Preserves backwards compatibility when callers omit pagination parameters.
 */
export function parsePaginationQuery(
  query: Record<string, unknown>,
  defaultLimit = 100,
  maxLimit = 200
): PaginationParams {
  const hasLimit = query.limit !== undefined;
  const hasOffset = query.offset !== undefined;
  if (!hasLimit && !hasOffset) {
    return { limit: defaultLimit, offset: 0, requested: false };
  }

  const parsed = paginationQuerySchema.safeParse({
    limit: query.limit,
    offset: query.offset,
  });
  if (!parsed.success) {
    throw ApiError.badRequest('Invalid pagination parameters', parsed.error.flatten());
  }

  return {
    limit: Math.min(maxLimit, Math.max(1, parsed.data.limit ?? defaultLimit)),
    offset: Math.max(0, parsed.data.offset ?? 0),
    requested: true,
  };
}

export function buildPaginationMeta(
  params: PaginationParams,
  total: number
): PaginationMeta {
  return {
    limit: params.limit,
    offset: params.offset,
    total,
    hasMore: params.offset + params.limit < total,
  };
}
