import { NewScheduledNotification, ScheduledNotification } from '../entities';
import { PushService } from './push.service';
import { logger } from '../shared/logger';
import { IScheduledNotificationRepository } from '../interfaces/repositories/scheduled_notification.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';

export class ScheduledNotificationService {
  constructor(
    private readonly pushService: PushService,
    private readonly notificationRepository: IScheduledNotificationRepository,
    private readonly userRepository: IUserRepository,
  ) {}

  async create(
    payload: Omit<NewScheduledNotification, 'id' | 'isSent' | 'createdAt' | 'updatedAt'>,
  ): Promise<ScheduledNotification> {
    return this.notificationRepository.create(payload);
  }

  async getAll(): Promise<ScheduledNotification[]> {
    return this.notificationRepository.getAll();
  }

  async processPendingNotifications(): Promise<void> {
    try {
      const now = new Date();

      const pending = await this.notificationRepository.getPending(now);

      if (pending.length === 0) return;

      const pushTokens = await this.userRepository.getAllPushTokens();

      if (pushTokens.length === 0) {
        logger.info('No push tokens available for pending scheduled notifications.');
      } else {
        for (const notification of pending) {
          const data = notification.data as { [key: string]: string } | undefined;
          await this.pushService.sendToMultipleUsers(
            pushTokens,
            notification.title,
            notification.body,
            data,
          );
        }
      }

      // Mark all processed as sent using efficient bulk update
      const ids = pending.map((n) => n.id);
      await this.notificationRepository.markAsSent(ids);

      logger.info(`Processed ${pending.length} scheduled notifications.`);
    } catch (error: unknown) {
      logger.error(`Error processing scheduled notifications: ${(error as Error).message}`);
    }
  }
}
