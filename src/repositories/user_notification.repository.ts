import { eq, and, desc, count } from 'drizzle-orm';
import { db } from '../db/connection';
import {
  userNotifications,
  UserNotification,
  NewUserNotification,
} from '../entities/user_notification.entity';
import { IUserNotificationRepository } from '../interfaces/repositories/user_notification.repository.interface';
import { GetUserNotificationsQueryInput } from '../dtos/user_notification.dto';

export class UserNotificationRepository implements IUserNotificationRepository {
  async findForUser(
    userId: string,
    filters: GetUserNotificationsQueryInput,
  ): Promise<{ notifications: UserNotification[]; total: number }> {
    const { page, limit, isRead } = filters;
    const offset = (page - 1) * limit;

    let whereClause = eq(userNotifications.userId, userId);

    if (isRead !== undefined) {
      whereClause = and(whereClause, eq(userNotifications.isRead, isRead)) as typeof whereClause;
    }

    const [totalResult, data] = await Promise.all([
      db.select({ count: count() }).from(userNotifications).where(whereClause),
      db
        .select()
        .from(userNotifications)
        .where(whereClause)
        .orderBy(desc(userNotifications.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    return {
      notifications: data,
      total: totalResult[0].count,
    };
  }

  async markAsRead(id: string, userId: string): Promise<UserNotification | null> {
    const [updated] = await db
      .update(userNotifications)
      .set({ isRead: true, updatedAt: new Date() })
      .where(and(eq(userNotifications.id, id), eq(userNotifications.userId, userId)))
      .returning();

    return updated || null;
  }

  async markAllAsRead(userId: string): Promise<void> {
    await db
      .update(userNotifications)
      .set({ isRead: true, updatedAt: new Date() })
      .where(and(eq(userNotifications.userId, userId), eq(userNotifications.isRead, false)));
  }

  async create(notification: NewUserNotification): Promise<UserNotification> {
    const [created] = await db.insert(userNotifications).values(notification).returning();

    return created;
  }

  async createMany(notifications: NewUserNotification[]): Promise<UserNotification[]> {
    if (notifications.length === 0) return [];
    return db.insert(userNotifications).values(notifications).returning();
  }

  async countUnread(userId: string): Promise<number> {
    const [result] = await db
      .select({ count: count() })
      .from(userNotifications)
      .where(and(eq(userNotifications.userId, userId), eq(userNotifications.isRead, false)));

    return Number(result?.count || 0);
  }
}
