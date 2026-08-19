import { Request, Response, NextFunction } from 'express';
import { ScheduledNotificationService } from '../services/scheduled_notification.service';

export class ScheduledNotificationController {
  public getAll = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const notifications = await ScheduledNotificationService.getAll();
      res.status(200).json({ success: true, data: notifications });
    } catch (error) {
      next(error);
    }
  };

  public create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { title, body, scheduledFor, data } = req.body;
      const notification = await ScheduledNotificationService.create({
        title,
        body,
        scheduledFor: new Date(scheduledFor),
        data,
      });
      res.status(201).json({ success: true, data: notification });
    } catch (error) {
      next(error);
    }
  };
}
