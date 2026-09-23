import { Request, Response } from 'express';
import { UserNotificationService } from '../services/user_notification.service';
import { GetUserNotificationsQueryInput } from '../dtos/user_notification.dto';

export class UserNotificationController {
  constructor(private readonly userNotificationService: UserNotificationService) {}

  getUserNotifications = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user!.id;
    const filters = req.query as unknown as GetUserNotificationsQueryInput;

    const result = await this.userNotificationService.getUserNotifications(userId, filters);

    res.json({
      status: 'success',
      data: result,
    });
  };

  markAsRead = async (req: Request & { user?: { id: string } }, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const notificationId = req.params.id;

    const notification = await this.userNotificationService.markAsRead(notificationId, userId);

    res.json({
      status: 'success',
      data: notification,
    });
  };

  markAllAsRead = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user!.id;

    await this.userNotificationService.markAllAsRead(userId);

    res.json({
      status: 'success',
      message: 'All notifications marked as read',
    });
  };
}
