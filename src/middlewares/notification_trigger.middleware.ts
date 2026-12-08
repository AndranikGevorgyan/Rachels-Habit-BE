import { Request, Response, NextFunction } from 'express';
import { eq, and } from 'drizzle-orm';
import { notificationRuleRepository, scheduledNotificationRepository } from '../container';
import { db } from '../db/connection';
import { orders, orderUsers, users, roles } from '../entities';
import { logger } from '../shared/logger';

function formatOrderDate(d: Date | string | undefined | null): string {
  if (!d) return '';
  const date = typeof d === 'string' ? new Date(d) : d;
  if (isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatOrderDateTime(d: Date | string | undefined | null): string {
  if (!d) return '';
  const date = typeof d === 'string' ? new Date(d) : d;
  if (isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// Helper to replace dynamic placeholders like {{orderCode}} or {{user.address}} with context properties
function replaceTemplates(text: string, context: Record<string, unknown>): string {
  if (!text) return '';

  let processed = text.replace(/\{\{([^}]+)\}\}/g, (match, rawKey: string) => {
    const key = rawKey.trim();
    if (key in context && context[key] !== undefined && context[key] !== '') {
      return String(context[key]);
    }

    // Dot notation resolution
    const keys = key.split('.');
    let value: unknown = context;
    for (const k of keys) {
      if (value && typeof value === 'object' && k in value) {
        value = (value as Record<string, unknown>)[k];
      } else {
        value = undefined;
        break;
      }
    }
    if (value !== undefined && value !== null && value !== '') {
      return String(value);
    }
    return match; // return original match if not found yet
  });

  // Rebrand GetReal references to Rachel's Habit
  processed = processed
    .replace(/GetReal Food/g, "Rachel's Habit")
    .replace(/GetReal Box/g, "Rachel's Habit Cooler")
    .replace(/GetReal/g, "Rachel's Habit");

  // Clean up unfilled placeholders and any orphaned hash symbols before them
  processed = processed.replace(/#\{\{[^}]+\}\}/g, '').replace(/\{\{[^}]+\}\}/g, '');

  // Normalize multi-spaces
  return processed.replace(/\s{2,}/g, ' ').trim();
}

function calculateScheduledTime(
  delay: number,
  unit?: string,
  timing: 'before' | 'after' = 'after',
  baseDate: Date = new Date(),
): Date {
  if (typeof delay !== 'number' || delay <= 0) {
    return baseDate;
  }

  const normalized = (unit || 'minutes').toLowerCase().trim();
  let ms = delay * 60000;
  switch (normalized) {
    case 'seconds':
    case 'second':
    case 'sec':
    case 's':
      ms = delay * 1000;
      break;
    case 'minutes':
    case 'minute':
    case 'min':
    case 'm':
      ms = delay * 60000;
      break;
    case 'hours':
    case 'hour':
    case 'h':
      ms = delay * 3600000;
      break;
    case 'days':
    case 'day':
    case 'd':
      ms = delay * 86400000;
      break;
    case 'weeks':
    case 'week':
    case 'w':
      ms = delay * 604800000;
      break;
    default:
      ms = delay * 60000;
  }

  const offset = timing === 'before' ? -ms : ms;
  const target = new Date(baseDate.getTime() + offset);
  const now = new Date();
  return target < now ? now : target;
}

export const notificationTriggerMiddleware = (req: Request, res: Response, next: NextFunction) => {
  // Capture response body for accessing created or updated resource IDs
  const originalJson = res.json.bind(res);
  res.json = (body: unknown) => {
    res.locals.responseBody = body;
    return originalJson(body);
  };

  res.on('finish', async () => {
    // Only process for successful requests
    if (res.statusCode >= 200 && res.statusCode < 300) {
      try {
        const routePath = req.route ? req.route.path : '';
        // req.baseUrl is the mount path (e.g. /api/v1/orders), routePath is the specific route (e.g. /:id)
        const endpoint = `${req.baseUrl}${routePath}`.replace(/\/+$/, '');
        const method = req.method.toUpperCase();

        // Never auto-trigger notification rules from notification management endpoints themselves
        if (
          endpoint.startsWith('/api/v1/scheduled-notifications') ||
          endpoint.startsWith('/api/v1/notification-rules')
        ) {
          return;
        }

        const rules = await notificationRuleRepository.findByActionAndMethod(endpoint, method);
        if (!rules || rules.length === 0) {
          return;
        }

        // Try to identify an associated orderId
        const responseData = (
          res.locals.responseBody as { data?: Record<string, unknown> } | undefined
        )?.data;
        let orderId: string | undefined =
          (req.params as Record<string, string> | undefined)?.id ||
          (req.params as Record<string, string> | undefined)?.orderId ||
          (req.body as Record<string, string> | undefined)?.orderId ||
          (req.body as Record<string, string> | undefined)?.id;

        if (!orderId && endpoint.includes('/orders')) {
          orderId =
            (responseData?.order as { id?: string } | undefined)?.id ||
            (responseData?.id as string | undefined);
        }

        // Fetch order details if orderId is available
        interface OrderEntityRecord {
          id: string;
          orderCode: string | null;
          orderNumber: number;
          totalPrice: number;
          deliveryDate: Date;
        }
        let orderRecord: OrderEntityRecord | null = null;
        if (orderId) {
          try {
            const [foundOrder] = await db
              .select({
                id: orders.id,
                orderCode: orders.orderCode,
                orderNumber: orders.orderNumber,
                totalPrice: orders.totalPrice,
                deliveryDate: orders.deliveryDate,
              })
              .from(orders)
              .where(eq(orders.id, orderId))
              .limit(1);
            orderRecord = foundOrder || null;
          } catch {
            // non-fatal if orderId is not a UUID or not found
          }
        }

        // Identify target user ID
        let targetUserId =
          (req.body as { customerId?: string; userId?: string } | undefined)?.customerId ||
          (req.body as { customerId?: string; userId?: string } | undefined)?.userId ||
          (responseData?.order as { userId?: string } | undefined)?.userId ||
          (responseData?.userId as string | undefined);

        if (!targetUserId && orderId) {
          try {
            const [orderCustomer] = await db
              .select({ userId: orderUsers.userId })
              .from(orderUsers)
              .innerJoin(roles, eq(orderUsers.roleId, roles.id))
              .where(and(eq(orderUsers.orderId, orderId), eq(roles.name, 'customer')))
              .limit(1);
            if (orderCustomer) {
              targetUserId = orderCustomer.userId;
            } else {
              const [fallbackOrderUser] = await db
                .select({ userId: orderUsers.userId })
                .from(orderUsers)
                .where(eq(orderUsers.orderId, orderId))
                .limit(1);
              if (fallbackOrderUser) {
                targetUserId = fallbackOrderUser.userId;
              }
            }
          } catch {
            // Fallback to req.user?.id
          }
        }

        if (!targetUserId) {
          targetUserId = (req.user as { id?: string } | undefined)?.id;
        }

        // Fetch user record if targetUserId is available
        interface UserEntityRecord {
          id: string;
          name: string;
          address: string | null;
          aptUnit: string | null;
          city: string | null;
          state: string | null;
          zipCode: string | null;
        }
        let userRecord: UserEntityRecord | null = null;
        if (targetUserId) {
          try {
            const [foundUser] = await db
              .select({
                id: users.id,
                name: users.name,
                address: users.address,
                aptUnit: users.aptUnit,
                city: users.city,
                state: users.state,
                zipCode: users.zipCode,
              })
              .from(users)
              .where(eq(users.id, targetUserId))
              .limit(1);
            userRecord = foundUser || null;
          } catch {
            // non-fatal
          }
        }

        // Assemble formatted address
        const rawAddress =
          userRecord?.address || (req.user as { address?: string } | undefined)?.address;
        const aptUnit =
          userRecord?.aptUnit || (req.user as { aptUnit?: string } | undefined)?.aptUnit;
        const fullAddress = rawAddress
          ? `${rawAddress}${aptUnit ? ` Apt ${aptUnit}` : ''}`
          : 'your delivery address';

        // Order fields
        const respOrder = responseData?.order as
          { orderCode?: string; orderNumber?: number } | undefined;
        const orderCode =
          orderRecord?.orderCode ||
          (orderRecord?.orderNumber ? String(orderRecord.orderNumber) : '') ||
          respOrder?.orderCode ||
          (respOrder?.orderNumber ? String(respOrder.orderNumber) : '');

        const orderTotal =
          orderRecord?.totalPrice !== undefined
            ? (orderRecord.totalPrice / 100).toFixed(2)
            : (req.body as { totalPrice?: number | string } | undefined)?.totalPrice !== undefined
              ? (Number((req.body as { totalPrice?: number | string }).totalPrice) / 100).toFixed(2)
              : '';

        const deliveryDateRaw =
          orderRecord?.deliveryDate || (req.body as { deliveryDate?: string })?.deliveryDate;
        const deliveryDate = formatOrderDate(deliveryDateRaw);
        const pickupDate = (req.body as { pickupDate?: string })?.pickupDate
          ? formatOrderDate((req.body as { pickupDate?: string }).pickupDate)
          : deliveryDateRaw
            ? formatOrderDate(new Date(new Date(deliveryDateRaw).getTime() + 86400000))
            : 'tomorrow';
        const deadlineDate = (req.body as { deadlineDate?: string })?.deadlineDate
          ? formatOrderDate((req.body as { deadlineDate?: string }).deadlineDate)
          : deliveryDateRaw
            ? formatOrderDate(new Date(new Date(deliveryDateRaw).getTime() - 2 * 86400000))
            : 'the deadline';
        const cutoffTime = (req.body as { cutoffTime?: string })?.cutoffTime
          ? formatOrderDateTime((req.body as { cutoffTime?: string }).cutoffTime)
          : 'the cutoff time';

        const templateContext: Record<string, unknown> = {
          orderCode,
          orderNumber: orderRecord?.orderNumber ? String(orderRecord.orderNumber) : orderCode,
          orderTotal,
          deliveryDate,
          pickupDate,
          timeWindow: (req.body as { timeWindow?: string })?.timeWindow || '8 AM – 5 PM',
          deadlineDate,
          cutoffTime,
          zipCode:
            userRecord?.zipCode ||
            (req.body as { zipCode?: string })?.zipCode ||
            (req.query as { zipCode?: string })?.zipCode ||
            '',
          'user.address': fullAddress,
          'user.name': userRecord?.name || (req.user as { name?: string })?.name || 'there',
          address: fullAddress,
          name: userRecord?.name || (req.user as { name?: string })?.name || 'there',
          params: req.params,
          body: req.body,
          query: req.query,
          user: { ...(req.user || {}), ...(userRecord || {}) },
        };

        for (const rule of rules) {
          // If the rule targets a specific status transition (e.g. on_route, delivered, cooler_pickup, return, cancelled),
          // only fire if the request body status matches.
          if (rule.targetStatus) {
            const requestedStatus = (req.body as { status?: string } | undefined)?.status;
            if (requestedStatus !== rule.targetStatus) {
              continue;
            }
          }

          const processedTitle = replaceTemplates(rule.title, templateContext);
          const processedSubtext = replaceTemplates(rule.subtext, templateContext);

          let baseDate = new Date();
          if (rule.timing === 'before') {
            const rawDate =
              (req.body as { deliveryDate?: string })?.deliveryDate ||
              (req.body as { cutoffTime?: string })?.cutoffTime ||
              orderRecord?.deliveryDate;
            if (rawDate) {
              const parsed = new Date(rawDate);
              if (!isNaN(parsed.getTime())) {
                baseDate = parsed;
              }
            }
          }

          const scheduledFor = calculateScheduledTime(
            rule.scheduleDelay,
            rule.scheduleUnit,
            rule.timing,
            baseDate,
          );

          await scheduledNotificationRepository.create({
            title: processedTitle,
            body: processedSubtext,
            scheduledFor,
            data: {
              ruleId: rule.id,
              notificationCode: rule.notificationCode,
              iconUrl: rule.iconUrl || undefined,
              imageUrl: rule.iconUrl || undefined,
              trigger: rule.trigger || undefined,
              targetStatus: rule.targetStatus || undefined,
              category: rule.category || 'orderUpdates',
              timing: rule.timing,
              originalUrl: req.originalUrl,
              params: req.params,
              method: req.method,
              userId: targetUserId,
              type: endpoint.includes('/orders') ? 'order' : 'system',
            },
          });

          logger.info(`Scheduled notification created from rule ${rule.id} for ${scheduledFor}`);
        }
      } catch (error) {
        logger.error(
          `Error in notificationTriggerMiddleware: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  });

  next();
};
