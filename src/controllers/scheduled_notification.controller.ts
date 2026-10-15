import { Request, Response } from 'express';
import { ScheduledNotificationService } from '../services/scheduled_notification.service';

export class ScheduledNotificationController {
  constructor(private readonly scheduledNotificationService: ScheduledNotificationService) {}

  public getAll = async (_req: Request, res: Response): Promise<void> => {
    const notifications = await this.scheduledNotificationService.getAll();
    res.status(200).json({ status: 'success', data: { notifications } });
  };

  public create = async (req: Request, res: Response): Promise<void> => {
    const { title, body, scheduledFor, data } = req.body;
    const notification = await this.scheduledNotificationService.create({
      title,
      body,
      scheduledFor: new Date(scheduledFor),
      data,
    });
    res.status(201).json({ status: 'success', data: { notification } });
  };

  public delete = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.scheduledNotificationService.delete([id]);
    res.status(200).json({ status: 'success', message: 'Scheduled notification deleted' });
  };
}
