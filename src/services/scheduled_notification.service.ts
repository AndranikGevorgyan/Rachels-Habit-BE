import { NewScheduledNotification, ScheduledNotification, users, roles } from '../entities';
import { PushService } from './push.service';
import { logger } from '../shared/logger';
import { IScheduledNotificationRepository } from '../interfaces/repositories/scheduled_notification.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IUserNotificationRepository } from '../interfaces/repositories/user_notification.repository.interface';
import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { eq, and } from 'drizzle-orm';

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

  async getAll(filter?: { isSent?: boolean }): Promise<ScheduledNotification[]> {
    return this.notificationRepository.getAll(filter);
  }

  async getById(id: string): Promise<ScheduledNotification> {
    const notification = await this.notificationRepository.findById(id);
    if (!notification) {
      throw new NotFoundError(`Scheduled notification with ID ${id} not found`);
    }
    return notification;
  }

  async update(
    id: string,
    payload: {
      title?: string;
      body?: string;
      scheduledFor?: Date;
      iconUrl?: string | null;
      category?: string | null;
      targetRole?: string;
      data?: Record<string, unknown>;
    },
  ): Promise<ScheduledNotification> {
    const existing = await this.getById(id);
    const existingData = (existing.data as Record<string, unknown>) || {};
    const mergedData = {
      ...existingData,
      ...(payload.data || {}),
      ...(payload.iconUrl !== undefined ? { iconUrl: payload.iconUrl } : {}),
      ...(payload.category !== undefined ? { category: payload.category } : {}),
      ...(payload.targetRole ? { targetRole: payload.targetRole } : {}),
    };

    const shouldResetSent =
      payload.scheduledFor instanceof Date && payload.scheduledFor.getTime() > Date.now();

    const updated = await this.notificationRepository.update(id, {
      ...(payload.title ? { title: payload.title } : {}),
      ...(payload.body ? { body: payload.body } : {}),
      ...(payload.scheduledFor ? { scheduledFor: payload.scheduledFor } : {}),
      ...(shouldResetSent ? { isSent: false } : {}),
      data: mergedData,
    });

    if (!updated) {
      throw new NotFoundError(`Scheduled notification with ID ${id} not found`);
    }
    return updated;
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
            // Broadcast to active customers (default) or specified target role
            const targetRoleName =
              typeof rawData.targetRole === 'string' ? rawData.targetRole : 'customer';

            let roleUsersQuery = db
              .select({
                id: users.id,
                pushToken: users.pushToken,
                notificationPreferences: users.notificationPreferences,
              })
              .from(users)
              .innerJoin(roles, eq(users.roleId, roles.id))
              .where(and(eq(users.isBlocked, false), eq(users.status, 'regular')));

            if (targetRoleName !== 'all') {
              roleUsersQuery = db
                .select({
                  id: users.id,
                  pushToken: users.pushToken,
                  notificationPreferences: users.notificationPreferences,
                })
                .from(users)
                .innerJoin(roles, eq(users.roleId, roles.id))
                .where(
                  and(
                    eq(roles.name, targetRoleName),
                    eq(users.isBlocked, false),
                    eq(users.status, 'regular'),
                  ),
                );
            }

            const activeTargetUsers = await roleUsersQuery;

            if (activeTargetUsers.length > 0) {
              const userNotifs = activeTargetUsers.map((u) => ({
                userId: u.id,
                title: cleanTitle,
                body: cleanBody,
                type: notificationType,
                category: rawCategory || 'deliveryReminders',
                iconUrl: iconUrl || null,
                isRead: false,
                data: rawData,
              }));
              await this.userNotificationRepository.createMany(userNotifs);

              const targetTokens: string[] = [];
              for (const u of activeTargetUsers) {
                if (!u.pushToken) continue;
                const prefs = u.notificationPreferences || {};
                if (prefs.pushEnabled === false) continue;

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
                if (categoryAllowed) {
                  targetTokens.push(u.pushToken);
                }
              }

              if (targetTokens.length > 0) {
                await this.pushService.sendToMultipleUsers(
                  targetTokens,
                  cleanTitle,
                  cleanBody,
                  fcmData,
                  undefined,
                  iconUrl || undefined,
                );
              }
            }
          }

          const isRecurringWeekly =
            rawData.isRepeatable === true || rawData.type === 'weekly_scheduled_announcement';

          if (isRecurringWeekly) {
            const currentSchedTime = new Date(notification.scheduledFor).getTime();
            const nextSched = new Date(currentSchedTime + 7 * 24 * 60 * 60 * 1000);
            await this.notificationRepository.update(notification.id, {
              scheduledFor: nextSched,
              isSent: false,
            });
            logger.info(
              `Recurring weekly notification ${notification.id} dispatched and rescheduled for ${nextSched.toISOString()}.`,
            );
          } else {
            await this.notificationRepository.markAsSent([notification.id]);
          }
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
