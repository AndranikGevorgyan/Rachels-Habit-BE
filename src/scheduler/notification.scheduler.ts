import cron from 'node-cron';
import { logger } from '../shared/logger';
import { ScheduledNotificationService } from '../services/scheduled_notification.service';

export const startNotificationScheduler = () => {
  cron.schedule('* * * * *', async () => {
    try {
      await ScheduledNotificationService.processPendingNotifications();
    } catch (error: any) {
      logger.error(`Error in notification scheduler cron job: ${error.message}`);
    }
  });

  logger.info('Notification scheduler started. Cron job running every minute.');
};
