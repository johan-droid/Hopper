/**
 * Queue Transport — optional Vercel Queues publisher.
 *
 * The PostgreSQL job store is the durable system of record and the only
 * consumer in production is the scheduled drain of that outbox
 * (`vercel.json` → `schedules.queue-drain` → `/api/cron/queue-drain`).
 *
 * Vercel Queues push delivery is NOT wired up: a `queue/v2beta` trigger can
 * only attach to a Serverless Function, and this backend runs as a container
 * service. Publishing to a topic nobody consumes would be wasted I/O, so the
 * transport defaults to disabled even on Vercel and only publishes when
 * explicitly opted in (for example after adding a real serverless consumer).
 *
 * `QUEUE_TRANSPORT`:
 *   off    (default) — never publish; the DB outbox + schedule is the path
 *   vercel            — force publishing (only useful with a real consumer)
 */

import { send } from '@vercel/queue';
import { CI_EVENTS_TOPIC, QueueMessage } from './types.js';

export type QueueTransportMode = 'vercel-queue' | 'disabled';

export interface PublishResult {
  published: boolean;
  messageId?: string | null;
  reason?: string;
}

export function getQueueTransportMode(): QueueTransportMode {
  const explicit = (process.env.QUEUE_TRANSPORT || 'off').toLowerCase();

  if (explicit === 'vercel' || explicit === 'vercel-queue') {
    return 'vercel-queue';
  }
  return 'disabled';
}

/**
 * Publish a message to the Vercel Queue topic. Never throws: the caller decides
 * whether the durable database row is sufficient acknowledgement.
 */
export async function publishQueueMessage(message: QueueMessage): Promise<PublishResult> {
  if (getQueueTransportMode() === 'disabled') {
    return { published: false, reason: 'transport_disabled' };
  }

  try {
    const { messageId } = await send(CI_EVENTS_TOPIC, message, {
      // Dedup window bounded by retention; the SDK dedupes on this key.
      idempotencyKey: message.idempotencyKey,
      retentionSeconds: 86400,
    });

    return { published: true, messageId: messageId ?? null };
  } catch (err: any) {
    // A duplicate is a success: the message is already queued.
    const name = err?.constructor?.name || err?.name;
    if (name === 'DuplicateMessageError' || /duplicate/i.test(err?.message || '')) {
      return { published: true, messageId: null, reason: 'duplicate' };
    }

    console.error(`[Queue] Vercel Queue publish failed: ${err?.message || err}`);
    return { published: false, reason: err?.message || 'publish_failed' };
  }
}

export function getQueueTopicName(): string {
  return CI_EVENTS_TOPIC;
}
