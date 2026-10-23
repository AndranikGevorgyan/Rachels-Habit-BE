import { NewScheduledNotification, ScheduledNotification } from '../entities';
import { PushService } from './push.service';
import { logger } from '../shared/logger';
import { IScheduledNotificationRepository } from '../interfaces/repositories/scheduled_notification.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IUserNotificationRepository } from '../interfaces/repositories/user_notification.repository.interface';

export class ScheduledNotificationService {
  private isProcessing = false;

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
    if (this.isProcessing) {
      return;
    }

    this.isProcessing = true;
    try {
      const now = new Date();

      const pending = await this.notificationRepository.getPending(now);

      if (pending.length === 0) return;

      let dispatchedCount = 0;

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

          const iconUrl = typeof rawData.iconUrl === 'string' ? rawData.iconUrl : undefined;
          const rawCategory = typeof rawData.category === 'string' ? rawData.category : undefined;

          // Prepare string-only data map for FCM push notifications
          const fcmData: { [key: string]: string } = {};
          for (const [key, val] of Object.entries(rawData)) {
            if (val !== undefined && val !== null) {
              fcmData[key] = typeof val === 'object' ? JSON.stringify(val) : String(val);
            }
          }
          if (iconUrl) {
            fcmData.iconUrl = iconUrl;
            fcmData.imageUrl = iconUrl;
          }
          if (rawCategory) {
            fcmData.category = rawCategory;
          }

          const cleanTitle = (notification.title || '')
            .replace(/GetReal Food/g, "Rachel's Habit")
            .replace(/GetReal Box/g, "Rachel's Habit Cooler")
            .replace(/GetReal/g, "Rachel's Habit")
            .replace(/#\{\{[^}]+\}\}/g, '')
            .replace(/\{\{[^}]+\}\}/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim();

          const cleanBody = (notification.body || '')
            .replace(/GetReal Food/g, "Rachel's Habit")
            .replace(/GetReal Box/g, "Rachel's Habit Cooler")
            .replace(/GetReal/g, "Rachel's Habit")
            .replace(/#\{\{[^}]+\}\}/g, '')
            .replace(/\{\{[^}]+\}\}/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim();

          if (targetUserId) {
            // 1. Create In-App Notification in user_notifications
            await this.userNotificationRepository.create({
              userId: targetUserId,
              title: cleanTitle,
              body: cleanBody,
              type: notificationType,
              category: rawCategory || 'orderUpdates',
              iconUrl: iconUrl || null,
              isRead: false,
              data: rawData,
            });

            // Calculate actual unread count for badge after the new notification is saved
            const unreadCount = await this.userNotificationRepository.countUnread(targetUserId);

            // 2. Check user preferences before sending targeted push notification
            const user = await this.userRepository.findById(targetUserId);
            const prefs = user?.notificationPreferences || {};
            const pushMasterEnabled = prefs.pushEnabled !== false;

            let categoryAllowed = true;
            if (rawCategory === 'orderUpdates') {
              categoryAllowed = prefs.orderUpdates !== false;
            } else if (rawCategory === 'deliveryReminders') {
              categoryAllowed = prefs.deliveryReminders !== false;
            } else if (rawCategory === 'subscriptionAlerts') {
              categoryAllowed = prefs.subscriptionAlerts !== false;
            } else if (rawCategory === 'promotions') {
              categoryAllowed = prefs.promotions !== false;
            } else {
              if (notificationType === 'order') {
                categoryAllowed = prefs.orderUpdates !== false;
              } else if (notificationType === 'reminder' || notificationType === 'delivery') {
                categoryAllowed = prefs.deliveryReminders !== false;
              } else if (notificationType === 'subscription') {
                categoryAllowed = prefs.subscriptionAlerts !== false;
              } else if (notificationType === 'promo' || notificationType === 'promotions') {
                categoryAllowed = prefs.promotions !== false;
              }
            }

            if (user?.pushToken && pushMasterEnabled && categoryAllowed) {
              await this.pushService.sendNotification(
                user.pushToken,
                cleanTitle,
                cleanBody,
                fcmData,
                `scheduled notification ${notification.id} for user ${targetUserId}`,
                unreadCount,
                iconUrl || undefined,
              );
            } else if (!user?.pushToken) {
              logger.info(
                `User ${targetUserId} has no push token. In-app notification created only.`,
              );
            } else {
              logger.info(
                `User ${targetUserId} muted ${rawCategory || notificationType} notifications. In-app notification created only.`,
              );
            }
          } else {
            // Broadcast to all active users
            const userIds = await this.userRepository.getAllUserIds();
            if (userIds.length > 0) {
              const userNotifs = userIds.map((userId) => ({
                userId,
                title: cleanTitle,
                body: cleanBody,
                type: notificationType,
                category: rawCategory || 'orderUpdates',
                iconUrl: iconUrl || null,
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
                cleanTitle,
                cleanBody,
                fcmData,
                undefined,
                iconUrl || undefined,
              );
            }
          }

          await this.notificationRepository.delete([notification.id]);
          dispatchedCount++;
        } catch (itemError: unknown) {
          logger.error(
            `Error processing scheduled notification ${notification.id}: ${(itemError as Error).message}`,
          );
        }
      }

      logger.info(`Processed and dispatched ${dispatchedCount} scheduled notifications.`);
    } catch (error: unknown) {
      logger.error(`Error processing scheduled notifications: ${(error as Error).message}`);
    } finally {
      this.isProcessing = false;
    }
  }

  async delete(ids: string[]): Promise<void> {
    return this.notificationRepository.delete(ids);
  }

  async sendDirectNotification(
    userId: string,
    title: string,
    body: string,
    options: {
      type?: string;
      category?:
        'orderUpdates' | 'deliveryReminders' | 'subscriptionAlerts' | 'promotions' | 'system';
      iconUrl?: string;
      data?: Record<string, unknown>;
    } = {},
  ): Promise<void> {
    const rawCategory = options.category || 'orderUpdates';
    const notificationType = options.type || 'order';
    const iconUrl =
      options.iconUrl ||
      'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png';
    const rawData = options.data || {};

    const cleanTitle = (title || '')
      .replace(/GetReal Food/g, "Rachel's Habit")
      .replace(/GetReal Box/g, "Rachel's Habit Cooler")
      .replace(/GetReal/g, "Rachel's Habit")
      .replace(/#\{\{[^}]+\}\}/g, '')
      .replace(/\{\{[^}]+\}\}/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    const cleanBody = (body || '')
      .replace(/GetReal Food/g, "Rachel's Habit")
      .replace(/GetReal Box/g, "Rachel's Habit Cooler")
      .replace(/GetReal/g, "Rachel's Habit")
      .replace(/#\{\{[^}]+\}\}/g, '')
      .replace(/\{\{[^}]+\}\}/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    // 1. Create In-App Notification in user_notifications
    await this.userNotificationRepository.create({
      userId,
      title: cleanTitle,
      body: cleanBody,
      type: notificationType,
      category: rawCategory,
      iconUrl,
      isRead: false,
      data: rawData,
    });

    const unreadCount = await this.userNotificationRepository.countUnread(userId);

    // 2. Check user preferences before sending targeted push notification
    const user = await this.userRepository.findById(userId);
    const prefs = user?.notificationPreferences || {};
    const pushMasterEnabled = prefs.pushEnabled !== false;

    let categoryAllowed = true;
    if (rawCategory === 'orderUpdates') {
      categoryAllowed = prefs.orderUpdates !== false;
    } else if (rawCategory === 'deliveryReminders') {
      categoryAllowed = prefs.deliveryReminders !== false;
    } else if (rawCategory === 'subscriptionAlerts') {
      categoryAllowed = prefs.subscriptionAlerts !== false;
    } else if (rawCategory === 'promotions') {
      categoryAllowed = prefs.promotions !== false;
    }

    const fcmData: { [key: string]: string } = {};
    for (const [key, val] of Object.entries(rawData)) {
      if (val !== undefined && val !== null) {
        fcmData[key] = typeof val === 'object' ? JSON.stringify(val) : String(val);
      }
    }
    if (iconUrl) {
      fcmData.iconUrl = iconUrl;
      fcmData.imageUrl = iconUrl;
    }
    if (rawCategory) {
      fcmData.category = rawCategory;
    }

    if (user?.pushToken && pushMasterEnabled && categoryAllowed) {
      await this.pushService.sendNotification(
        user.pushToken,
        cleanTitle,
        cleanBody,
        fcmData,
        `direct notification for user ${userId}`,
        unreadCount,
        iconUrl,
      );
    } else if (!user?.pushToken) {
      logger.info(`User ${userId} has no push token. In-app notification created only.`);
    } else {
      logger.info(
        `User ${userId} muted ${rawCategory || notificationType} notifications. In-app notification created only.`,
      );
    }
  }
}
