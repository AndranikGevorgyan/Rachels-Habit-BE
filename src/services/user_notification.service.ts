import { IUserNotificationRepository } from '../interfaces/repositories/user_notification.repository.interface';
import { GetUserNotificationsQueryInput } from '../dtos/user_notification.dto';
import { UserNotification, NewUserNotification } from '../entities/user_notification.entity';
import { NotFoundError } from '../shared/errors/app-error';

export class UserNotificationService {
  constructor(private readonly userNotificationRepository: IUserNotificationRepository) {}

  async getUserNotifications(
    userId: string,
    filters: GetUserNotificationsQueryInput,
  ): Promise<{
    notifications: UserNotification[];
    total: number;
    page: number;
    limit: number;
    unreadCount: number;
  }> {
    const [{ notifications, total }, unreadCount] = await Promise.all([
      this.userNotificationRepository.findForUser(userId, filters),
      this.userNotificationRepository.countUnread(userId),
    ]);
    return {
      notifications,
      total,
      page: filters.page,
      limit: filters.limit,
      unreadCount,
    };
  }

  async markAsRead(id: string, userId: string): Promise<UserNotification> {
    const notification = await this.userNotificationRepository.markAsRead(id, userId);

    if (!notification) {
      throw new NotFoundError('Notification not found or access denied');
    }

    return notification;
  }

  async markAllAsRead(userId: string): Promise<void> {
    await this.userNotificationRepository.markAllAsRead(userId);
  }

  async createNotification(notification: NewUserNotification): Promise<UserNotification> {
    return this.userNotificationRepository.create(notification);
  }
}
