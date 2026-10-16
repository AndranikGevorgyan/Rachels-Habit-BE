import { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { notificationRuleRepository, scheduledNotificationRepository } from '../container';
import { db } from '../db/connection';
import { orderUsers } from '../entities';
import { logger } from '../shared/logger';

// Helper to replace dynamic placeholders like {{id}} or {{user.name}} with req properties
function replaceTemplates(text: string, req: Request): string {
  return text.replace(/\{\{([^}]+)\}\}/g, (match, key: string) => {
    key = key.trim();
    // basic dot notation resolution on req
    const keys = key.split('.');
    let value: unknown = {
      params: req.params,
      body: req.body,
      query: req.query,
      user: req.user,
    };

    for (const k of keys) {
      if (value && typeof value === 'object' && k in value) {
        value = (value as Record<string, unknown>)[k];
      } else {
        return match; // return original if not found
      }
    }
    return String(value);
  });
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
  res.on('finish', async () => {
    // Only process for successful requests
    if (res.statusCode >= 200 && res.statusCode < 300) {
      try {
        const routePath = req.route ? req.route.path : '';
        // req.baseUrl is the mount path (e.g. /api/v1/orders), routePath is the specific route (e.g. /:id)
        // ensure no trailing slash issues
        const endpoint = `${req.baseUrl}${routePath}`.replace(/\/+$/, '');
        const method = req.method.toUpperCase();

        const rules = await notificationRuleRepository.findByActionAndMethod(endpoint, method);

        for (const rule of rules) {
          // If the rule targets a specific status transition (e.g. on_route, delivered, cooler_pickup, return, cancelled),
          // only fire if the request body status matches.
          if (rule.targetStatus) {
            const requestedStatus = (req.body as { status?: string } | undefined)?.status;
            if (requestedStatus !== rule.targetStatus) {
              continue;
            }
          }

          const processedTitle = replaceTemplates(rule.title, req);
          const processedSubtext = replaceTemplates(rule.subtext, req);

          let baseDate = new Date();
          if (rule.timing === 'before') {
            const rawDate =
              (req.body as { deliveryDate?: string })?.deliveryDate ||
              (req.body as { cutoffTime?: string })?.cutoffTime;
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

          let targetUserId =
            (req.body as { customerId?: string; userId?: string } | undefined)?.customerId ||
            (req.body as { customerId?: string; userId?: string } | undefined)?.userId;

          if (!targetUserId && req.params?.id && endpoint.includes('/orders')) {
            try {
              const [orderCustomer] = await db
                .select({ userId: orderUsers.userId })
                .from(orderUsers)
                .where(eq(orderUsers.orderId, req.params.id))
                .limit(1);
              if (orderCustomer) {
                targetUserId = orderCustomer.userId;
              }
            } catch {
              // Fallback to req.user?.id
            }
          }

          if (!targetUserId) {
            targetUserId = (req.user as { id?: string } | undefined)?.id;
          }

          await scheduledNotificationRepository.create({
            title: processedTitle,
            body: processedSubtext,
            scheduledFor,
            data: {
              ruleId: rule.id,
              notificationCode: rule.notificationCode,
              iconUrl: rule.iconUrl || undefined,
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
