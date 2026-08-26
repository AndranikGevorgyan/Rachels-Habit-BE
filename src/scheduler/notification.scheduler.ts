import cron from 'node-cron';
import { logger } from '../shared/logger';
import { scheduledNotificationService } from '../container';

export const startNotificationScheduler = () => {
  cron.schedule('* * * * *', async () => {
    try {
      await scheduledNotificationService.processPendingNotifications();
    } catch (error: unknown) {
      logger.error(`Error in notification scheduler cron job: ${(error as Error).message}`);
    }
  });

  logger.info('Notification scheduler started. Cron job running every minute.');
};
