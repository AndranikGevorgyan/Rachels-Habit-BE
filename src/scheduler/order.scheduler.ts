import cron from 'node-cron';
import { logger } from '../shared/logger';
import { orderService, subscriptionService } from '../container';

export const startOrderScheduler = () => {
  // Run daily at midnight
  cron.schedule('0 0 * * *', async () => {
    try {
      const archivedCount = await orderService.archiveOldOrders(7);
      if (archivedCount > 0) {
        logger.info(`Order scheduler: Automatically archived ${archivedCount} old orders.`);
      }
    } catch (error: unknown) {
      logger.error(`Error in order scheduler cron job: ${(error as Error).message}`);
    }
  });

  // Run every Wednesday at 6 AM to process weekly subscriptions
  cron.schedule('0 6 * * 3', async () => {
    try {
      const createdCount = await subscriptionService.processWeeklySubscriptions();
      if (createdCount > 0) {
        logger.info(
          `Order scheduler: Automatically generated ${createdCount} weekly subscription orders.`,
        );
      }
    } catch (error: unknown) {
      logger.error(`Error in order scheduler (weekly subs): ${(error as Error).message}`);
    }
  });

  logger.info('Order scheduler started. Cron jobs configured.');
};
