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

  // Run hourly to process time-based order transitions (advance to on_route on delivery date, cooler_pickup after delivery)
  cron.schedule('0 * * * *', async () => {
    try {
      const result = await orderService.advanceScheduledOrders();
      if (result.onRouteCount > 0 || result.coolerPickupCount > 0) {
        logger.info(
          `Order scheduler: Automatically advanced ${result.onRouteCount} orders to on_route and ${result.coolerPickupCount} orders to cooler_pickup.`,
        );
      }
    } catch (error: unknown) {
      logger.error(
        `Error in order scheduler (scheduled order transitions): ${(error as Error).message}`,
      );
    }
  });

  // Run every 10 minutes to process cutoff deadlines (cancel low-value weekly orders <$100 & reschedule for next week)
  cron.schedule('*/10 * * * *', async () => {
    try {
      const result = await orderService.processCutoffOrders();
      if (result.cancelledCount > 0) {
        logger.info(
          `Order scheduler: Auto-cancelled ${result.cancelledCount} low-value weekly orders (<$100) and cloned for next week.`,
        );
      }
    } catch (error: unknown) {
      logger.error(`Error in order scheduler (cutoff orders): ${(error as Error).message}`);
    }
  });

  logger.info('Order scheduler started. Cron jobs configured.');
};
