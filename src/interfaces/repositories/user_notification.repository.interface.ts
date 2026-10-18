import { UserNotification, NewUserNotification } from '../../entities/user_notification.entity';
import { GetUserNotificationsQueryInput } from '../../dtos/user_notification.dto';

export interface IUserNotificationRepository {
  findForUser(
    userId: string,
    filters: GetUserNotificationsQueryInput,
  ): Promise<{ notifications: UserNotification[]; total: number }>;
  markAsRead(id: string, userId: string): Promise<UserNotification | null>;
  markAllAsRead(userId: string): Promise<void>;
  create(notification: NewUserNotification): Promise<UserNotification>;
  createMany(notifications: NewUserNotification[]): Promise<UserNotification[]>;
  countUnread(userId: string): Promise<number>;
}
