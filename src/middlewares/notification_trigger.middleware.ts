import { Request, Response, NextFunction } from 'express';
import { db } from '../db/connection';
import { notificationRules } from '../entities/notification_rule.entity';
import { scheduledNotifications } from '../entities/scheduled_notification.entity';
import { eq, and } from 'drizzle-orm';
import { logger } from '../shared/logger';
import { AuthenticatedRequest } from './auth.middleware';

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
      user: (req as AuthenticatedRequest).user,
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

function calculateScheduledTime(delay: number, unit: string): Date {
  const now = new Date();
  switch (unit) {
    case 'minutes':
      return new Date(now.getTime() + delay * 60000);
    case 'hours':
      return new Date(now.getTime() + delay * 3600000);
    case 'days':
      return new Date(now.getTime() + delay * 86400000);
    case 'weeks':
      return new Date(now.getTime() + delay * 604800000);
    default:
      return new Date(now.getTime() + delay * 60000); // default to minutes
  }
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

        const rules = await db
          .select()
          .from(notificationRules)
          .where(
            and(eq(notificationRules.action, endpoint), eq(notificationRules.httpMethod, method)),
          );

        for (const rule of rules) {
          const processedTitle = replaceTemplates(rule.title, req);
          const processedSubtext = replaceTemplates(rule.subtext, req);
          const scheduledFor = calculateScheduledTime(rule.scheduleDelay, rule.scheduleUnit);

          await db.insert(scheduledNotifications).values({
            title: processedTitle,
            body: processedSubtext,
            scheduledFor,
            data: {
              ruleId: rule.id,
              originalUrl: req.originalUrl,
              params: req.params,
              method: req.method,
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
