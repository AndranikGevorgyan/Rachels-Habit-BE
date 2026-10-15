import { NewScheduledNotification, ScheduledNotification } from '../entities';
import { PushService } from './push.service';
import { logger } from '../shared/logger';
import { IScheduledNotificationRepository } from '../interfaces/repositories/scheduled_notification.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IUserNotificationRepository } from '../interfaces/repositories/user_notification.repository.interface';

export class ScheduledNotificationService {
  constructor(
    private readonly pushService: PushService,
    private readonly notificationRepository: IScheduledNotificationRepository,
    private readonly userRepository: IUserRepository,
    private readonly userNotificationRepository: IUserNotificationRepository,
  ) {}

  async create(
    payload: Omit<NewScheduledNotification, 'id' | 'isSent' | 'createdAt' | 'updatedAt'>,
  ): Promise<ScheduledNotification> {
    return this.notificationRepository.create(payload);
  }

  async getAll(): Promise<ScheduledNotification[]> {
    return this.notificationRepository.getAll();
  }

  async processPendingNotifications(): Promise<void> {
    try {
      const now = new Date();

      const pending = await this.notificationRepository.getPending(now);

      if (pending.length === 0) return;

      for (const notification of pending) {
        try {
          const rawData = (notification.data as Record<string, unknown>) || {};
          const targetUserId =
            (typeof rawData.userId === 'string' && rawData.userId) ||
            (typeof rawData.customerId === 'string' && rawData.customerId) ||
            (typeof rawData.targetUserId === 'string' && rawData.targetUserId) ||
            undefined;

          const notificationType =
            (typeof rawData.type === 'string' && rawData.type) ||
            (rawData.originalUrl && String(rawData.originalUrl).includes('/orders')
              ? 'order'
              : 'system');

          // Prepare string-only data map for FCM push notifications
          const fcmData: { [key: string]: string } = {};
          for (const [key, val] of Object.entries(rawData)) {
            if (val !== undefined && val !== null) {
              fcmData[key] = typeof val === 'object' ? JSON.stringify(val) : String(val);
            }
          }

          if (targetUserId) {
            // 1. Create In-App Notification in user_notifications
            await this.userNotificationRepository.create({
              userId: targetUserId,
              title: notification.title,
              body: notification.body,
              type: notificationType,
              isRead: false,
              data: rawData,
            });

            // 2. Send targeted push notification if user has a push token
            const user = await this.userRepository.findById(targetUserId);
            if (user?.pushToken) {
              await this.pushService.sendNotification(
                user.pushToken,
                notification.title,
                notification.body,
                fcmData,
                `scheduled notification ${notification.id} for user ${targetUserId}`,
              );
            } else {
              logger.info(
                `User ${targetUserId} has no push token. In-app notification created only.`,
              );
            }
          } else {
            // Broadcast to all active users
            const userIds = await this.userRepository.getAllUserIds();
            if (userIds.length > 0) {
              const userNotifs = userIds.map((userId) => ({
                userId,
                title: notification.title,
                body: notification.body,
                type: notificationType,
                isRead: false,
                data: rawData,
              }));
              await this.userNotificationRepository.createMany(userNotifs);
            }

            // Broadcast push notifications
            const pushTokens = await this.userRepository.getAllPushTokens();
            if (pushTokens.length > 0) {
              await this.pushService.sendToMultipleUsers(
                pushTokens,
                notification.title,
                notification.body,
                fcmData,
              );
            }
          }
        } catch (itemError: unknown) {
          logger.error(
            `Error processing scheduled notification ${notification.id}: ${(itemError as Error).message}`,
          );
        }
      }

      // Delete processed notifications from queue since they are delivered and saved in user_notifications
      const ids = pending.map((n) => n.id);
      await this.notificationRepository.delete(ids);

      logger.info(`Processed and dispatched ${pending.length} scheduled notifications.`);
    } catch (error: unknown) {
      logger.error(`Error processing scheduled notifications: ${(error as Error).message}`);
    }
  }

  async delete(ids: string[]): Promise<void> {
    return this.notificationRepository.delete(ids);
  }
}
