import { eq, and, lte, inArray } from 'drizzle-orm';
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

  async getAll(): Promise<ScheduledNotification[]> {
    return db.select().from(scheduledNotifications).orderBy(scheduledNotifications.scheduledFor);
  }

  async getPending(now: Date): Promise<ScheduledNotification[]> {
    return db
      .select()
      .from(scheduledNotifications)
      .where(
        and(
          eq(scheduledNotifications.isSent, false),
          lte(scheduledNotifications.scheduledFor, now),
        ),
      );
  }

  async markAsSent(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    await db
      .update(scheduledNotifications)
      .set({ isSent: true, updatedAt: new Date() })
      .where(inArray(scheduledNotifications.id, ids));
  }

  async delete(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    await db.delete(scheduledNotifications).where(inArray(scheduledNotifications.id, ids));
  }
}
