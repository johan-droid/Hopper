/**
 * In-App Notification Repository (`hopper_notifications`).
 * Persists deduplicated, user-scoped read/unread notifications without leaking restricted details.
 */

import { DatabaseExecutor, getDatabaseExecutor } from '../client.js';

export interface NotificationRecord {
  id: string;
  recipient_profile_id: string;
  kind: string;
  title: string;
  body: string;
  link_route: string | null;
  dedupe_key: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export class NotificationsRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async create(input: {
    recipientProfileId: string;
    kind: string;
    title: string;
    body: string;
    linkRoute?: string | null;
    dedupeKey?: string | null;
  }): Promise<NotificationRecord | null> {
    const res = await this.db.query<NotificationRecord>(
      `INSERT INTO hopper_notifications (
         recipient_profile_id, kind, title, body, link_route, dedupe_key
       ) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (recipient_profile_id, dedupe_key) WHERE dedupe_key IS NOT NULL
       DO NOTHING
       RETURNING *`,
      [
        input.recipientProfileId,
        input.kind,
        input.title.slice(0, 160),
        input.body.slice(0, 500),
        input.linkRoute || null,
        input.dedupeKey || null,
      ]
    );
    return res.rows[0] || null;
  }

  async listForUser(
    recipientProfileId: string,
    options: { unreadOnly?: boolean; limit?: number } = {}
  ): Promise<{ notifications: NotificationRecord[]; unreadCount: number }> {
    const limit = Math.min(50, Math.max(1, options.limit ?? 20));
    const whereClause = options.unreadOnly
      ? 'WHERE recipient_profile_id = $1 AND is_read = false'
      : 'WHERE recipient_profile_id = $1';

    const [rowsRes, countRes] = await Promise.all([
      this.db.query<NotificationRecord>(
        `SELECT * FROM hopper_notifications
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT $2`,
        [recipientProfileId, limit]
      ),
      this.db.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM hopper_notifications
         WHERE recipient_profile_id = $1 AND is_read = false`,
        [recipientProfileId]
      ),
    ]);

    return {
      notifications: rowsRes.rows,
      unreadCount: Number(countRes.rows[0]?.total || 0),
    };
  }

  async markRead(recipientProfileId: string, notificationId: string): Promise<NotificationRecord | null> {
    const res = await this.db.query<NotificationRecord>(
      `UPDATE hopper_notifications
       SET is_read = true, read_at = COALESCE(read_at, NOW())
       WHERE id = $1 AND recipient_profile_id = $2
       RETURNING *`,
      [notificationId, recipientProfileId]
    );
    return res.rows[0] || null;
  }

  async markAllRead(recipientProfileId: string): Promise<number> {
    const res = await this.db.query(
      `UPDATE hopper_notifications
       SET is_read = true, read_at = COALESCE(read_at, NOW())
       WHERE recipient_profile_id = $1 AND is_read = false`,
      [recipientProfileId]
    );
    return res.rowCount ?? 0;
  }

  async listProfileIdsByRole(flag: 'is_feedback_admin' | 'is_security_reviewer'): Promise<string[]> {
    const col = flag === 'is_security_reviewer' ? 'is_security_reviewer' : 'is_feedback_admin';
    const res = await this.db.query<{ id: string }>(
      `SELECT id FROM user_profiles WHERE ${col} = true LIMIT 50`
    );
    return res.rows.map((r) => r.id);
  }
}
