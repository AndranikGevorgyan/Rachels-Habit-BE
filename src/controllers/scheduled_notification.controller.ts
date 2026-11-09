import { Request, Response } from 'express';
import { ScheduledNotificationService } from '../services/scheduled_notification.service';

export class ScheduledNotificationController {
  constructor(private readonly scheduledNotificationService: ScheduledNotificationService) {}

  public getAll = async (req: Request, res: Response): Promise<void> => {
    const isSentParam = req.query.isSent;
    const filter = typeof isSentParam === 'string' ? { isSent: isSentParam === 'true' } : undefined;
    const notifications = await this.scheduledNotificationService.getAll(filter);
    res.status(200).json({ status: 'success', data: { notifications } });
  };

  public getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const notification = await this.scheduledNotificationService.getById(id);
    res.status(200).json({ status: 'success', data: { notification } });
  };

  public create = async (req: Request, res: Response): Promise<void> => {
    const {
      title,
      header,
      body,
      description,
      subtext,
      scheduledFor,
      iconUrl,
      category,
      targetRole,
      data,
    } = req.body;

    const resolvedTitle = (title || header || '').trim();
    const resolvedBody = (body || description || subtext || '').trim();
    const resolvedDate = new Date(scheduledFor);

    const mergedData: Record<string, unknown> = {
      ...(data || {}),
      ...(iconUrl ? { iconUrl } : {}),
      ...(category ? { category } : {}),
      targetRole: targetRole || 'customer',
    };

    const notification = await this.scheduledNotificationService.create({
      title: resolvedTitle,
      body: resolvedBody,
      scheduledFor: resolvedDate,
      data: mergedData,
    });
    res.status(201).json({ status: 'success', data: { notification } });
  };

  public update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const {
      title,
      header,
      body,
      description,
      subtext,
      scheduledFor,
      iconUrl,
      category,
      targetRole,
      data,
    } = req.body;

    const resolvedTitle = title || header ? (title || header).trim() : undefined;
    const resolvedBody =
      body || description || subtext ? (body || description || subtext).trim() : undefined;

    const notification = await this.scheduledNotificationService.update(id, {
      title: resolvedTitle,
      body: resolvedBody,
      scheduledFor: scheduledFor ? new Date(scheduledFor) : undefined,
      iconUrl,
      category,
      targetRole,
      data,
    });
    res.status(200).json({ status: 'success', data: { notification } });
  };

  public delete = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.scheduledNotificationService.delete([id]);
    res.status(200).json({ status: 'success', message: 'Scheduled notification deleted' });
  };
}
