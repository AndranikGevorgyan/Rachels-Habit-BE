import { eq, lte, and } from 'drizzle-orm';
import { db } from '../db/connection';
import { scheduledNotifications, NewScheduledNotification } from '../entities';
import { users } from '../entities';
import { PushService } from './push.service';
import { logger } from '../shared/logger';

export class ScheduledNotificationService {
  constructor(private readonly pushService: PushService) {}

  async create(
    payload: Omit<NewScheduledNotification, 'id' | 'isSent' | 'createdAt' | 'updatedAt'>,
  ) {
    const [notification] = await db.insert(scheduledNotifications).values(payload).returning();
    return notification;
  }

  async getAll() {
    return db.select().from(scheduledNotifications).orderBy(scheduledNotifications.scheduledFor);
  }

  async processPendingNotifications() {
    try {
      const now = new Date();

      const pending = await db
        .select()
        .from(scheduledNotifications)
        .where(
          and(
            eq(scheduledNotifications.isSent, false),
            lte(scheduledNotifications.scheduledFor, now),
          ),
        );

      if (pending.length === 0) return;

      const allUsers = await db.select({ pushToken: users.pushToken }).from(users);
      const pushTokens = allUsers
        .map((u) => u.pushToken)
        .filter((token): token is string => token !== null && token !== '');

      if (pushTokens.length === 0) {
        logger.info('No push tokens available for pending scheduled notifications.');
      } else {
        for (const notification of pending) {
          const data = notification.data as { [key: string]: string } | undefined;
          await this.pushService.sendToMultipleUsers(
            pushTokens,
            notification.title,
            notification.body,
            data,
          );
        }
      }

      // Mark all processed as sent
      const ids = pending.map((n) => n.id);
      for (const id of ids) {
        await db
          .update(scheduledNotifications)
          .set({ isSent: true, updatedAt: new Date() })
          .where(eq(scheduledNotifications.id, id));
      }

      logger.info(`Processed ${pending.length} scheduled notifications.`);
    } catch (error: unknown) {
      logger.error(`Error processing scheduled notifications: ${(error as Error).message}`);
    }
  }
}
