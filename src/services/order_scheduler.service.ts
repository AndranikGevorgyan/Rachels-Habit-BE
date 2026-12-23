import crypto from 'crypto';
import { db } from '../db/connection';
import { adjustStockForStatusChange } from '../helpers/stock.helper';
import {
  isOrderPastCustomerCutoff,
  getOrderCutoffDate,
  getUpcomingCutoffDate,
} from '../helpers/order.helper';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { ISubscriptionRepository } from '../interfaces/repositories/subscription.repository.interface';
import { ScheduledNotificationService } from './scheduled_notification.service';
import { StripeService } from './stripe.service';
import { orders, orderUsers, users, roles } from '../entities';
import { notificationRules } from '../entities/notification_rule.entity';
import { userNotifications } from '../entities/user_notification.entity';
import { BUSINESS_RULES } from '../shared/constants';
import { logger } from '../shared/logger';
import { getDeliveryWeekRange } from '../utils/date.util';
import { eq, and, lt, lte, gte, or, sql, ne, isNotNull } from 'drizzle-orm';

type NotificationCategory =
  'orderUpdates' | 'deliveryReminders' | 'subscriptionAlerts' | 'promotions' | 'system';

const DEFAULT_ALERT_ICON_URL =
  'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png';

/** Replaces supported `{{token}}` placeholders in a notification template string. */
function applyNotificationTokens(text: string, tokens: Record<string, string>): string {
  let result = text;
  for (const [key, value] of Object.entries(tokens)) {
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value);
  }
  return result;
}

/** Converts a notification rule's delay and unit into milliseconds. */
function parseRuleDelayMs(
  rule?: { scheduleDelay?: number | null; scheduleUnit?: string | null } | null,
  fallbackMs = 6 * 60 * 60 * 1000,
): number {
  if (!rule || typeof rule.scheduleDelay !== 'number' || rule.scheduleDelay <= 0) {
    return fallbackMs;
  }
  const unit = (rule.scheduleUnit || 'minutes').toLowerCase().trim();
  switch (unit) {
    case 'seconds':
    case 'second':
    case 'sec':
    case 's':
      return rule.scheduleDelay * 1000;
    case 'hours':
    case 'hour':
    case 'h':
      return rule.scheduleDelay * 3600 * 1000;
    case 'days':
    case 'day':
    case 'd':
      return rule.scheduleDelay * 86400 * 1000;
    case 'weeks':
    case 'week':
    case 'w':
      return rule.scheduleDelay * 7 * 86400 * 1000;
    case 'minutes':
    case 'minute':
    case 'min':
    case 'm':
    default:
      return rule.scheduleDelay * 60 * 1000;
  }
}

/** Checks if `now` falls inside the configured before/after timing window around `baseDate`. */
function isWithinScheduleWindow(
  now: Date,
  baseDate: Date,
  delayMs: number,
  timing: 'before' | 'after' = 'before',
): boolean {
  if (timing === 'before') {
    const windowStart = new Date(baseDate.getTime() - delayMs);
    return now.getTime() >= windowStart.getTime() && now.getTime() < baseDate.getTime();
  }
  const windowEnd = new Date(baseDate.getTime() + delayMs);
  return now.getTime() >= baseDate.getTime() && now.getTime() < windowEnd.getTime();
}

/** Handles cron-driven order lifecycle progression, cutoff enforcement, and reminder dispatches. */
export class OrderSchedulerService {
  private isProcessingCutoffOrders = false;

  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly cacheService: ICacheService,
    private readonly subscriptionRepository?: ISubscriptionRepository,
    private readonly scheduledNotificationService?: ScheduledNotificationService,
    private readonly stripeService?: StripeService,
  ) {}

  private async dispatchRuleToUser(params: {
    userId: string;
    rule: typeof notificationRules.$inferSelect;
    tokens: Record<string, string>;
    type: string;
    defaultCategory: NotificationCategory;
    defaultIconUrl?: string;
    extraData: Record<string, unknown>;
  }): Promise<void> {
    if (!this.scheduledNotificationService) return;
    const title = applyNotificationTokens(params.rule.title, params.tokens);
    const body = applyNotificationTokens(params.rule.subtext, params.tokens);
    const iconUrl = params.rule.iconUrl || params.defaultIconUrl || DEFAULT_ALERT_ICON_URL;

    await this.scheduledNotificationService.sendDirectNotification(params.userId, title, body, {
      type: params.type,
      category: (params.rule.category as NotificationCategory) || params.defaultCategory,
      iconUrl,
      data: {
        ruleId: params.rule.id,
        ...params.extraData,
      },
    });
  }

  /**
   * Advances loaded orders whose delivery date has passed into `on_route` and triggers
   * cutoff checks and deadline reminders.
   */
  async advanceScheduledOrders(
    now: Date = new Date(),
  ): Promise<{ onRouteCount: number; coolerPickupCount: number }> {
    await this.processDeadlineReminders(now);
    await this.processCutoffOrders(now);

    const dueStandardOrders = await db.query.orders.findMany({
      where: and(eq(orders.status, 'loaded'), lte(orders.deliveryDate, now)),
      with: { items: true },
    });

    let standardAdvancedCount = 0;
    for (const dueOrder of dueStandardOrders) {
      let advanced = false;
      await db.transaction(async (tx) => {
        const [claimed] = await tx
          .update(orders)
          .set({
            status: 'on_route',
            onRouteAt: now,
            updatedAt: now,
          })
          .where(and(eq(orders.id, dueOrder.id), eq(orders.status, 'loaded')))
          .returning({ id: orders.id });

        if (!claimed) return;
        advanced = true;

        await adjustStockForStatusChange(
          tx,
          dueOrder.type,
          'loaded',
          'on_route',
          dueOrder.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          dueOrder.id,
        );
      });

      if (advanced) {
        standardAdvancedCount++;
        try {
          await this.cacheService.del(`order:${dueOrder.id}`);
        } catch (err) {
          logger.warn(`Redis delete failed for order ${dueOrder.id}: ${(err as Error).message}`);
        }
      }
    }

    const result = await this.orderRepository.advanceScheduledOrders(now);
    return {
      onRouteCount: standardAdvancedCount + result.onRouteCount,
      coolerPickupCount: result.coolerPickupCount,
    };
  }

  /** Cancels sub-$100 weekly orders past cutoff and reschedules them for next week. */
  async processCutoffOrders(now: Date = new Date()): Promise<{
    cancelledCount: number;
    rescheduledCount: number;
  }> {
    if (this.isProcessingCutoffOrders) {
      return { cancelledCount: 0, rescheduledCount: 0 };
    }

    this.isProcessingCutoffOrders = true;
    try {
      const candidateOrders = await db.query.orders.findMany({
        where: and(
          eq(orders.status, 'requested'),
          lt(orders.totalPrice, BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS),
        ),
        with: {
          items: true,
          users: { with: { role: true } },
        },
      });

      let cancelledCount = 0;
      let rescheduledCount = 0;

      for (const order of candidateOrders) {
        const hasWeeklyItems = order.items.some((i) => i.frequency === 'weekly');
        const primaryUser = order.users.find((u) => u.role?.name === 'customer');
        let isWeekly = hasWeeklyItems;

        if (!isWeekly && primaryUser && this.subscriptionRepository) {
          const sub = await this.subscriptionRepository.findActiveByUserId(primaryUser.userId);
          if (sub) isWeekly = true;
        }

        if (!isWeekly || !primaryUser || !primaryUser.role) continue;
        if (!isOrderPastCustomerCutoff(order.deliveryDate, now)) continue;

        try {
          const wasClaimed = await db.transaction(async (tx) => {
            const [claimed] = await tx
              .update(orders)
              .set({ status: 'cancelled', cancelledAt: now, updatedAt: now })
              .where(and(eq(orders.id, order.id), eq(orders.status, 'requested')))
              .returning({ id: orders.id });

            if (!claimed) return false;

            const itemsList = order.items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
            }));
            await adjustStockForStatusChange(
              tx,
              order.type,
              order.status,
              'cancelled',
              itemsList,
              order.id,
            );

            const nextDeliveryDate = new Date(order.deliveryDate);
            nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);

            const userLinks = await tx
              .select({ userId: orderUsers.userId, roleId: orderUsers.roleId })
              .from(orderUsers)
              .where(eq(orderUsers.orderId, order.id));

            const prefix = order.type === 'distributor' ? 'DISTORD' : 'CUSTORD';
            const newOrderCode = `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
            const newDeliveryCode = `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

            const clonedItems = order.items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              price: item.price,
              cost: item.cost,
              frequency: item.frequency,
              preOrderInformation: item.preOrderInformation,
            }));

            const newOrder = await this.orderRepository.create(
              {
                type: order.type,
                distributorId: order.distributorId || undefined,
                communicationChannel: order.communicationChannel || undefined,
                deliveryDate: nextDeliveryDate,
                orderCode: newOrderCode,
                deliveryCode: newDeliveryCode,
                totalPrice: order.totalPrice,
                deliveryFee: order.deliveryFee,
              },
              clonedItems,
              userLinks,
              tx,
            );

            if (primaryUser && this.subscriptionRepository) {
              const activeSub = await this.subscriptionRepository.findActiveByUserId(
                primaryUser.userId,
                tx,
              );
              if (activeSub) {
                const subDelivery = new Date(nextDeliveryDate);
                subDelivery.setDate(subDelivery.getDate() + 7);
                subDelivery.setHours(12, 0, 0, 0);
                await this.subscriptionRepository.updateNextDeliveryDate(
                  activeSub.id,
                  subDelivery,
                  tx,
                );
              }
            }

            cancelledCount++;
            rescheduledCount++;
            logger.info(
              `Cutoff reached: Weekly order ${order.id} total ($${(order.totalPrice / 100).toFixed(2)}) is < $100. Automatically cancelled and rescheduled as new order ${newOrder.id} for ${nextDeliveryDate.toISOString()}.`,
            );
            return true;
          });

          if (!wasClaimed) continue;

          await this.cacheService.del(`order:${order.id}`);

          if (primaryUser && primaryUser.role && this.scheduledNotificationService) {
            try {
              const cancelRules = await db.query.notificationRules.findMany({
                where: or(
                  eq(notificationRules.trigger, 'This Week’s Order Has Been Canceled'),
                  eq(notificationRules.action, '/api/v1/orders/cutoff-cancelled'),
                ),
              });
              const nextDeliveryFormatted = new Date(
                new Date(order.deliveryDate).getTime() + 7 * 86400 * 1000,
              ).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                timeZone: 'America/New_York',
              });

              for (const customRule of cancelRules) {
                await this.dispatchRuleToUser({
                  userId: primaryUser.userId,
                  rule: customRule,
                  tokens: {
                    orderCode: order.orderCode || '',
                    deliveryDate: nextDeliveryFormatted,
                  },
                  type: 'order',
                  defaultCategory: 'orderUpdates',
                  extraData: {
                    orderId: order.id,
                    orderCode: order.orderCode,
                    type: 'weekly_order_cancelled_below_minimum',
                  },
                });
              }
            } catch (notifErr) {
              logger.error(
                `Failed to send cancellation notification for order ${order.id}: ${(notifErr as Error).message}`,
              );
            }
          }
        } catch (err) {
          logger.error(
            `Failed to auto-cancel and reschedule low-value weekly order ${order.id}: ${(err as Error).message}`,
          );
        }
      }

      return { cancelledCount, rescheduledCount };
    } finally {
      this.isProcessingCutoffOrders = false;
    }
  }

  /** Captures unpaid Stripe PaymentIntents for orders whose customer cutoff has passed. */
  async processCutoffPayments(now: Date = new Date()): Promise<{
    processedCount: number;
    successCount: number;
    failedCount: number;
  }> {
    if (!this.stripeService) {
      return { processedCount: 0, successCount: 0, failedCount: 0 };
    }

    const candidateOrders = await db.query.orders.findMany({
      where: and(
        ne(orders.status, 'cancelled'),
        ne(orders.status, 'return'),
        ne(orders.status, 'archived'),
        eq(orders.paymentStatus, 'unpaid'),
        isNotNull(orders.stripePaymentIntentId),
      ),
      with: {
        items: true,
        users: { with: { role: true } },
      },
    });

    let processedCount = 0;
    let successCount = 0;
    let failedCount = 0;

    for (const order of candidateOrders) {
      if (!order.stripePaymentIntentId) continue;
      if (!isOrderPastCustomerCutoff(order.deliveryDate, now)) continue;

      const primaryUser = order.users.find((u) => u.role?.name === 'customer');
      const totalFormatted = `$${((order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0)) / 100).toFixed(2)}`;
      const deliveryFormatted = order.deliveryDate
        ? new Date(order.deliveryDate).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'America/New_York',
          })
        : '';

      processedCount++;
      try {
        const expectedAmount = Math.max(
          50,
          order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0),
        );
        try {
          await this.stripeService.updatePaymentIntentAmount(
            order.stripePaymentIntentId,
            expectedAmount,
          );
        } catch (updateErr) {
          logger.warn(
            `Could not re-sync PaymentIntent amount for order ${order.orderCode || order.id} before confirmation: ${(updateErr as Error).message}`,
          );
        }

        const intent = await this.stripeService.confirmPaymentIntent(order.stripePaymentIntentId);
        if (intent.status === 'succeeded') {
          await this.orderRepository.update(
            order.id,
            { paymentStatus: 'paid' },
            undefined,
            undefined,
          );
          successCount++;
          logger.info(
            `Post-cutoff payment succeeded for order ${order.orderCode || order.id} ($${(order.totalPrice / 100).toFixed(2)})`,
          );

          if (primaryUser && this.scheduledNotificationService) {
            const chargedRules = await db.query.notificationRules.findMany({
              where: or(
                eq(notificationRules.trigger, 'Weekly Order Charged'),
                eq(notificationRules.action, '/api/v1/orders/:id/charge'),
              ),
            });
            for (const rule of chargedRules) {
              await this.dispatchRuleToUser({
                userId: primaryUser.userId,
                rule,
                tokens: {
                  orderCode: order.orderCode || '',
                  totalPrice: totalFormatted,
                  deliveryDate: deliveryFormatted,
                },
                type: 'order',
                defaultCategory: 'orderUpdates',
                defaultIconUrl:
                  'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/order_confirmed.png',
                extraData: {
                  orderId: order.id,
                  orderCode: order.orderCode,
                  type: 'weekly_order_locked',
                },
              });
            }
          }
        } else {
          logger.warn(
            `PaymentIntent ${intent.id} status is ${intent.status} post-cutoff for order ${order.id}`,
          );
        }
      } catch (err) {
        failedCount++;
        logger.error(
          `Post-cutoff payment confirmation failed for order ${order.orderCode || order.id}: ${(err as Error).message}`,
        );
        await this.orderRepository.update(
          order.id,
          { paymentStatus: 'failed' },
          undefined,
          undefined,
        );

        if (primaryUser && this.scheduledNotificationService) {
          try {
            const failedRules = await db.query.notificationRules.findMany({
              where: or(
                eq(notificationRules.trigger, 'Payment Failed'),
                eq(notificationRules.action, '/api/v1/orders/:id/payment-failed'),
              ),
            });
            for (const rule of failedRules) {
              await this.dispatchRuleToUser({
                userId: primaryUser.userId,
                rule,
                tokens: {
                  orderCode: order.orderCode || '',
                  totalPrice: totalFormatted,
                  deliveryDate: deliveryFormatted,
                  cutoffTime: 'Sunday at 9:00 PM',
                },
                type: 'order',
                defaultCategory: 'orderUpdates',
                extraData: {
                  orderId: order.id,
                  orderCode: order.orderCode,
                  type: 'weekly_payment_failed',
                },
              });
            }
          } catch (notifErr) {
            logger.error(
              `Failed to send payment failed notification for order ${order.id}: ${(notifErr as Error).message}`,
            );
          }
        }
      }
    }

    return { processedCount, successCount, failedCount };
  }

  /** Sends below-minimum and approaching-cutoff reminder notifications for active cycles. */
  async processDeadlineReminders(now: Date = new Date()): Promise<{
    deadlineRemindersCount: number;
    belowMinimumRemindersCount: number;
  }> {
    if (!this.scheduledNotificationService) {
      return { deadlineRemindersCount: 0, belowMinimumRemindersCount: 0 };
    }

    let deadlineRemindersCount = 0;
    let belowMinimumRemindersCount = 0;

    const [deadlineRules, belowMinRules] = await Promise.all([
      db.query.notificationRules.findMany({
        where: or(
          eq(notificationRules.trigger, 'Hurry Up! Deadline Is Coming'),
          eq(notificationRules.action, '/api/v1/orders/cutoff'),
        ),
      }),
      db.query.notificationRules.findMany({
        where: or(
          eq(notificationRules.trigger, 'Your Order Is Below $100'),
          eq(notificationRules.action, '/api/v1/orders/cutoff-below-minimum'),
        ),
      }),
    ]);

    const candidateOrders = await db.query.orders.findMany({
      where: eq(orders.status, 'requested'),
      with: {
        items: true,
        users: { with: { role: true } },
      },
    });

    // 1. Process "Your Order Is Below $100" rules for candidate requested orders
    for (let rIdx = 0; rIdx < belowMinRules.length; rIdx++) {
      const belowMinRule = belowMinRules[rIdx];
      const belowMinDelayMs = parseRuleDelayMs(belowMinRule, 6 * 60 * 60 * 1000);
      const belowMinTiming = (belowMinRule.timing as 'before' | 'after') || 'before';

      for (const order of candidateOrders) {
        const primaryUser = order.users.find((u) => u.role?.name === 'customer');
        if (!primaryUser) continue;

        const cutoff = getOrderCutoffDate(order.deliveryDate);
        if (!cutoff) continue;

        if (
          isWithinScheduleWindow(now, cutoff, belowMinDelayMs, belowMinTiming) &&
          order.totalPrice < BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS
        ) {
          const ruleDedupeCondition =
            rIdx === 0
              ? or(
                  sql`${userNotifications.data}->>'ruleId' = ${belowMinRule.id}`,
                  sql`${userNotifications.data}->>'ruleId' IS NULL`,
                )
              : sql`${userNotifications.data}->>'ruleId' = ${belowMinRule.id}`;

          const belowMinSent = await db.query.userNotifications.findFirst({
            where: and(
              eq(userNotifications.userId, primaryUser.userId),
              sql`${userNotifications.data}->>'orderId' = ${order.id}`,
              sql`${userNotifications.data}->>'type' = 'weekly_order_below_minimum'`,
              ruleDedupeCondition,
            ),
          });

          if (!belowMinSent) {
            await this.dispatchRuleToUser({
              userId: primaryUser.userId,
              rule: belowMinRule,
              tokens: {
                orderCode: order.orderCode || '',
                cutoffTime: 'Sunday at 9:00 PM',
              },
              type: 'delivery',
              defaultCategory: 'deliveryReminders',
              extraData: {
                orderId: order.id,
                orderCode: order.orderCode,
                type: 'weekly_order_below_minimum',
                cutoffDate: cutoff.toISOString(),
              },
            });
            belowMinimumRemindersCount++;
          }
        }
      }
    }

    // 2. Process "Hurry Up! Deadline Is Coming" rules
    const currentCutoff = getUpcomingCutoffDate(now);
    const cutoffIso = currentCutoff.toISOString();

    for (let rIdx = 0; rIdx < deadlineRules.length; rIdx++) {
      const deadlineRule = deadlineRules[rIdx];
      const deadlineDelayMs = parseRuleDelayMs(deadlineRule, 6 * 60 * 60 * 1000);
      const deadlineTiming = (deadlineRule.timing as 'before' | 'after') || 'before';

      if (!isWithinScheduleWindow(now, currentCutoff, deadlineDelayMs, deadlineTiming)) {
        continue;
      }

      const notifiedUserIds = new Set<string>();
      const ruleDedupeCondition =
        rIdx === 0
          ? or(
              sql`${userNotifications.data}->>'ruleId' = ${deadlineRule.id}`,
              sql`${userNotifications.data}->>'ruleId' IS NULL`,
            )
          : sql`${userNotifications.data}->>'ruleId' = ${deadlineRule.id}`;

      for (const order of candidateOrders) {
        const primaryUser = order.users.find((u) => u.role?.name === 'customer');
        if (!primaryUser) continue;

        const orderCutoff = getOrderCutoffDate(order.deliveryDate);
        if (!orderCutoff || orderCutoff.getTime() !== currentCutoff.getTime()) continue;

        const deadlineSent = await db.query.userNotifications.findFirst({
          where: and(
            eq(userNotifications.userId, primaryUser.userId),
            sql`${userNotifications.data}->>'type' = 'weekly_cutoff_deadline'`,
            sql`${userNotifications.data}->>'cutoffDate' = ${cutoffIso}`,
            ruleDedupeCondition,
          ),
        });

        if (!deadlineSent) {
          await this.dispatchRuleToUser({
            userId: primaryUser.userId,
            rule: deadlineRule,
            tokens: {
              orderCode: order.orderCode || '',
              cutoffTime: 'Sunday at 9:00 PM',
            },
            type: 'delivery',
            defaultCategory: 'deliveryReminders',
            extraData: {
              orderId: order.id,
              orderCode: order.orderCode,
              type: 'weekly_cutoff_deadline',
              cutoffDate: cutoffIso,
            },
          });
          deadlineRemindersCount++;
        }
        notifiedUserIds.add(primaryUser.userId);
      }

      const customerRole =
        (await this.roleRepository?.findByName('customer')) ||
        (await db.query.roles.findFirst({ where: eq(roles.name, 'customer') }));

      if (customerRole) {
        const allCustomers = await db.query.users.findMany({
          where: and(
            eq(users.roleId, customerRole.id),
            eq(users.status, 'regular'),
            eq(users.isBlocked, false),
          ),
        });

        const upcomingDeliveryDate = new Date(currentCutoff.getTime() + 3 * 86400 * 1000);
        const { startOfWeek, endOfWeek } = getDeliveryWeekRange(upcomingDeliveryDate);

        for (const customer of allCustomers) {
          if (notifiedUserIds.has(customer.id)) continue;

          const deadlineSent = await db.query.userNotifications.findFirst({
            where: and(
              eq(userNotifications.userId, customer.id),
              sql`${userNotifications.data}->>'type' = 'weekly_cutoff_deadline'`,
              sql`${userNotifications.data}->>'cutoffDate' = ${cutoffIso}`,
              ruleDedupeCondition,
            ),
          });
          if (deadlineSent) continue;

          const [paidOrder] = await db
            .select({ id: orders.id })
            .from(orders)
            .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
            .where(
              and(
                eq(orderUsers.userId, customer.id),
                eq(orders.paymentStatus, 'paid'),
                ne(orders.status, 'cancelled'),
                gte(orders.deliveryDate, startOfWeek),
                lte(orders.deliveryDate, endOfWeek),
              ),
            )
            .limit(1);

          if (paidOrder) continue;

          await this.dispatchRuleToUser({
            userId: customer.id,
            rule: deadlineRule,
            tokens: { cutoffTime: 'Sunday at 9:00 PM' },
            type: 'delivery',
            defaultCategory: 'deliveryReminders',
            extraData: {
              type: 'weekly_cutoff_deadline',
              cutoffDate: cutoffIso,
            },
          });
          deadlineRemindersCount++;
        }
      }
    }

    return { deadlineRemindersCount, belowMinimumRemindersCount };
  }
}
