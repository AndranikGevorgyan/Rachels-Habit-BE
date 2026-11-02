import cron from 'node-cron';
import { logger } from '../shared/logger';
import { orderService, subscriptionService, userService } from '../container';

export const startOrderScheduler = () => {
  // Run daily at midnight
  cron.schedule('0 0 * * *', async () => {
    try {
      const archivedCount = await orderService.archiveOldOrders(7);
      if (archivedCount > 0) {
        logger.info(`Order scheduler: Automatically archived ${archivedCount} old orders.`);
      }
    } catch (error: unknown) {
      logger.error(
        `Error in order scheduler cron job (archive orders): ${(error as Error).message}`,
      );
    }

    try {
      const purgedCount = await userService.purgeExpiredDeletedUsers(30);
      if (purgedCount > 0) {
        logger.info(
          `Order scheduler: Automatically purged and anonymized ${purgedCount} accounts pending deletion >30 days.`,
        );
      }
    } catch (error: unknown) {
      logger.error(
        `Error in order scheduler cron job (purge deleted users): ${(error as Error).message}`,
      );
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

  // Run every 10 minutes to process cutoff deadlines (reminders 6h before & cancel/reschedule low-value weekly orders <$100)
  cron.schedule('*/10 * * * *', async () => {
    try {
      const remindersResult = await orderService.processDeadlineReminders();
      if (
        remindersResult.deadlineRemindersCount > 0 ||
        remindersResult.belowMinimumRemindersCount > 0
      ) {
        logger.info(
          `Order scheduler: Dispatched ${remindersResult.deadlineRemindersCount} deadline reminders and ${remindersResult.belowMinimumRemindersCount} below-minimum ($100) alerts.`,
        );
      }

      const result = await orderService.processCutoffOrders();
      if (result.cancelledCount > 0) {
        logger.info(
          `Order scheduler: Auto-cancelled ${result.cancelledCount} low-value weekly orders (<$100) and cloned for next week.`,
        );
      }

      const cutoffPaymentsResult = await orderService.processCutoffPayments();
      if (cutoffPaymentsResult.processedCount > 0) {
        logger.info(
          `Order scheduler: Processed ${cutoffPaymentsResult.processedCount} post-cutoff payments (${cutoffPaymentsResult.successCount} succeeded, ${cutoffPaymentsResult.failedCount} failed).`,
        );
      }
    } catch (error: unknown) {
      logger.error(
        `Error in order scheduler (cutoff orders/reminders): ${(error as Error).message}`,
      );
    }
  });

  logger.info('Order scheduler started. Cron jobs configured.');
};
