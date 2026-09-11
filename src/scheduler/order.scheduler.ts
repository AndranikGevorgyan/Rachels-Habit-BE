import cron from 'node-cron';
import { logger } from '../shared/logger';
import { orderService } from '../container';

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

  logger.info('Order scheduler started. Cron job running daily at midnight.');
};
