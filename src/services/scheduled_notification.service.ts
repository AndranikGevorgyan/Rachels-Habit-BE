import { NewScheduledNotification, ScheduledNotification, users, roles } from '../entities';
import { PushService } from './push.service';
import { logger } from '../shared/logger';
import { IScheduledNotificationRepository } from '../interfaces/repositories/scheduled_notification.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IUserNotificationRepository } from '../interfaces/repositories/user_notification.repository.interface';
import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { eq, and, inArray } from 'drizzle-orm';
import {
  extractNyWeekdayAndTime,
  getNextWeeklyOccurrence,
  normalizeWeekdayName,
} from '../helpers/order.helper';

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

  private isRecurringWeeklyData(rawData: Record<string, unknown>): boolean {
    if (
      rawData.isRepeatable === true ||
      rawData.isRepeatable === 'true' ||
      rawData.isRecurring === true ||
      rawData.isRecurring === 'true' ||
      rawData.type === 'weekly_scheduled_announcement' ||
      rawData.mode === 'weekly' ||
      rawData.mode === 'recurring'
    ) {
      return true;
    }
    if (typeof rawData.schedule === 'string' && /recur|week|repeat/i.test(rawData.schedule)) {
      return true;
    }
    return false;
  }

  private computeNextWeeklyOccurrence(
    currentScheduledFor: Date,
    rawData: Record<string, unknown>,
  ): Date {
    const dayOfWeek = normalizeWeekdayName(rawData.dayOfWeek);
    const timeStr =
      typeof rawData.time === 'string' && rawData.time.trim() ? rawData.time.trim() : undefined;
    // Reference point strictly after both now and the scheduled time so we always advance to the next future week
    const referenceNow = new Date(
      Math.max(Date.now(), new Date(currentScheduledFor).getTime()) + 60_000,
    );

    if (dayOfWeek) {
      return getNextWeeklyOccurrence(
        dayOfWeek,
        timeStr || extractNyWeekdayAndTime(new Date(currentScheduledFor)).time,
        referenceNow,
      );
    }

    const derived = extractNyWeekdayAndTime(new Date(currentScheduledFor));
    return getNextWeeklyOccurrence(derived.dayOfWeek, timeStr || derived.time, referenceNow);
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
      isRecurring?: boolean;
      dayOfWeek?: string;
      time?: string;
      data?: Record<string, unknown>;
    },
  ): Promise<ScheduledNotification> {
    const existing = await this.getById(id);
    const existingData = (existing.data as Record<string, unknown>) || {};
    const existingIsRecurring = this.isRecurringWeeklyData(existingData);
    const nextIsRecurring =
      payload.isRecurring !== undefined ? payload.isRecurring : existingIsRecurring;

    const mergedData: Record<string, unknown> = {
      ...existingData,
      ...(payload.data || {}),
      ...(payload.iconUrl !== undefined ? { iconUrl: payload.iconUrl } : {}),
      ...(payload.category !== undefined ? { category: payload.category } : {}),
      ...(payload.targetRole ? { targetRole: payload.targetRole } : {}),
    };

    let resolvedScheduledFor = payload.scheduledFor;
    let shouldResetSent =
      payload.scheduledFor instanceof Date && payload.scheduledFor.getTime() > Date.now();

    if (nextIsRecurring) {
      const refDate = payload.scheduledFor || existing.scheduledFor;
      const derived = extractNyWeekdayAndTime(new Date(refDate));
      const cleanDay =
        normalizeWeekdayName(payload.dayOfWeek) ||
        normalizeWeekdayName(existingData.dayOfWeek) ||
        derived.dayOfWeek;
      const cleanTime =
        payload.time ||
        (typeof existingData.time === 'string' && existingData.time.trim()) ||
        derived.time;

      mergedData.type = 'weekly_scheduled_announcement';
      mergedData.mode = 'weekly';
      mergedData.schedule = 'Recurring';
      mergedData.isRepeatable = true;
      mergedData.isRecurring = true;
      mergedData.dayOfWeek = cleanDay;
      mergedData.time = cleanTime;

      if (
        payload.isRecurring === true ||
        payload.dayOfWeek !== undefined ||
        payload.time !== undefined ||
        existing.isSent
      ) {
        resolvedScheduledFor = getNextWeeklyOccurrence(cleanDay, cleanTime);
        shouldResetSent = true;
      }
    } else if (payload.isRecurring === false) {
      delete mergedData.dayOfWeek;
      mergedData.type = 'one_time_scheduled_announcement';
      mergedData.mode = 'one_time';
      mergedData.schedule = 'One-time';
      mergedData.isRepeatable = false;
      mergedData.isRecurring = false;
      if (payload.time) {
        mergedData.time = payload.time;
      }
    }

    const updated = await this.notificationRepository.update(id, {
      ...(payload.title ? { title: payload.title } : {}),
      ...(payload.body ? { body: payload.body } : {}),
      ...(resolvedScheduledFor ? { scheduledFor: resolvedScheduledFor } : {}),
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
        const rawData = (notification.data as Record<string, unknown>) || {};
        const isRecurringWeekly = this.isRecurringWeeklyData(rawData);
        let rescheduled = false;

        try {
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
              .where(and(eq(users.isBlocked, false), inArray(users.status, ['regular', 'active'])));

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
                    inArray(users.status, ['regular', 'active']),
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

          if (isRecurringWeekly) {
            const nextSched = this.computeNextWeeklyOccurrence(
              new Date(notification.scheduledFor),
              rawData,
            );
            await this.notificationRepository.update(notification.id, {
              scheduledFor: nextSched,
              isSent: false,
            });
            rescheduled = true;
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
          // Never leave a recurring weekly notification permanently stuck as isSent=true after a transient error
          if (isRecurringWeekly && !rescheduled) {
            try {
              const nextSched = this.computeNextWeeklyOccurrence(
                new Date(notification.scheduledFor),
                rawData,
              );
              await this.notificationRepository.update(notification.id, {
                scheduledFor: nextSched,
                isSent: false,
              });
              logger.warn(
                `Recurring weekly notification ${notification.id} rescheduled for ${nextSched.toISOString()} despite dispatch error.`,
              );
            } catch (reschedErr: unknown) {
              logger.error(
                `Failed to reschedule recurring notification ${notification.id}: ${(reschedErr as Error).message}`,
              );
            }
          }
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
