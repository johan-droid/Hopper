/**
 * Hopper Queue & Async Event Ingestion Pipeline.
 *
 * Production: PostgreSQL durable outbox drained by /api/cron/queue-drain.
 * Local development: the same PostgreSQL job store drained by a polling worker.
 * Redis / BullMQ are no longer part of the architecture.
 */

export * from './types.js';
export * from './job-store.js';
export * from './coordination.js';
export * from './ci-queue.js';
export * from './consumer.js';
