import { inArray, sql, eq, desc } from 'drizzle-orm';
import { db } from '../db/connection';
import {
  scheduledNotifications,
  ScheduledNotification,
  NewScheduledNotification,
} from '../entities';
import { IScheduledNotificationRepository } from '../interfaces/repositories/scheduled_notification.repository.interface';

export class ScheduledNotificationRepository implements IScheduledNotificationRepository {
  async create(
    payload: Omit<NewScheduledNotification, 'id' | 'isSent' | 'createdAt' | 'updatedAt'>,
  ): Promise<ScheduledNotification> {
    const [notification] = await db.insert(scheduledNotifications).values(payload).returning();
    return notification;
  }

  async getAll(filter?: { isSent?: boolean }): Promise<ScheduledNotification[]> {
    if (filter?.isSent !== undefined) {
      return db
        .select()
        .from(scheduledNotifications)
        .where(eq(scheduledNotifications.isSent, filter.isSent))
        .orderBy(desc(scheduledNotifications.scheduledFor));
    }
    return db
      .select()
      .from(scheduledNotifications)
      .orderBy(desc(scheduledNotifications.scheduledFor));
  }

  async findById(id: string): Promise<ScheduledNotification | null> {
    const [notification] = await db
      .select()
      .from(scheduledNotifications)
      .where(eq(scheduledNotifications.id, id))
      .limit(1);
    return notification || null;
  }

  async update(
    id: string,
    payload: Partial<Omit<NewScheduledNotification, 'id' | 'createdAt'>>,
  ): Promise<ScheduledNotification | null> {
    const [updated] = await db
      .update(scheduledNotifications)
      .set({ ...payload, updatedAt: new Date() })
      .where(eq(scheduledNotifications.id, id))
      .returning();
    return updated || null;
  }

  async getPending(now: Date): Promise<ScheduledNotification[]> {
    const nowIso = now.toISOString();
    const res = await db.execute(sql`
      UPDATE scheduled_notifications
      SET is_sent = true, updated_at = NOW()
      WHERE id IN (
        SELECT id FROM scheduled_notifications
        WHERE is_sent = false AND scheduled_for <= ${nowIso}::timestamp
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *;
    `);

    return res.rows.map((row: Record<string, unknown>) => ({
      id: row.id as string,
      title: row.title as string,
      body: row.body as string,
      data: row.data as Record<string, unknown> | null,
      scheduledFor: new Date(row.scheduled_for as string | Date),
      isSent: row.is_sent as boolean,
      lastSentAt: row.last_sent_at ? new Date(row.last_sent_at as string | Date) : null,
      createdAt: new Date(row.created_at as string | Date),
      updatedAt: new Date(row.updated_at as string | Date),
    }));
  }

  async markAsSent(ids: string[], sentAt: Date = new Date()): Promise<void> {
    if (ids.length === 0) return;

    await db
      .update(scheduledNotifications)
      .set({ isSent: true, lastSentAt: sentAt, updatedAt: new Date() })
      .where(inArray(scheduledNotifications.id, ids));
  }

  async delete(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    await db.delete(scheduledNotifications).where(inArray(scheduledNotifications.id, ids));
  }
}
