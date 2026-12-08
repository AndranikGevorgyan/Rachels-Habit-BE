import { Request, Response } from 'express';
import { ScheduledNotificationService } from '../services/scheduled_notification.service';
import {
  extractNyWeekdayAndTime,
  getNextWeeklyOccurrence,
  normalizeWeekdayName,
} from '../helpers/order.helper';

export class ScheduledNotificationController {
  constructor(private readonly scheduledNotificationService: ScheduledNotificationService) {}

  private resolveRecurrenceFlag(body: Record<string, unknown>): boolean | undefined {
    const scheduleStr = typeof body.schedule === 'string' ? body.schedule.trim().toLowerCase() : '';
    const modeStr = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : '';
    if (/recur|week|repeat/.test(scheduleStr)) return true;
    if (/one[\s_-]*time|once|single/.test(scheduleStr)) return false;
    if (body.isRecurring === true || modeStr === 'weekly' || modeStr === 'recurring') return true;
    if (
      body.isRecurring === false ||
      modeStr === 'one_time' ||
      modeStr === 'one-time' ||
      modeStr === 'once' ||
      modeStr === 'datetime'
    ) {
      return false;
    }
    if (body.isRepeatable === true || modeStr === 'repeatable') return true;
    if (body.isRepeatable === false) return false;
    if (normalizeWeekdayName(body.dayOfWeek) || normalizeWeekdayName(body.day)) return true;
    return undefined;
  }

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
      date,
      time,
      day,
      dayOfWeek,
      iconUrl,
      category,
      targetRole,
      data,
    } = req.body;

    const resolvedTitle = (title || header || '').trim();
    const resolvedBody = (body || description || subtext || '').trim();
    const isRecurring = this.resolveRecurrenceFlag(req.body) === true;
    const weekday = normalizeWeekdayName(dayOfWeek) || normalizeWeekdayName(day);

    let parsedDate: Date | null = null;
    if (scheduledFor) {
      const d = new Date(scheduledFor);
      if (!isNaN(d.getTime())) parsedDate = d;
    } else if (date) {
      const d = new Date(`${String(date).trim()}T${String(time || '12:00').trim()}`);
      if (!isNaN(d.getTime())) parsedDate = d;
    }

    let resolvedDate: Date;
    const mergedData: Record<string, unknown> = {
      ...(data || {}),
      ...(iconUrl ? { iconUrl } : {}),
      ...(category ? { category } : {}),
      targetRole: targetRole || 'customer',
    };

    if (isRecurring) {
      const derived = parsedDate ? extractNyWeekdayAndTime(parsedDate) : null;
      const cleanDay = weekday || derived?.dayOfWeek || 'Sunday';
      const cleanTime = (typeof time === 'string' && time.trim()) || derived?.time || '12:00';
      resolvedDate = getNextWeeklyOccurrence(cleanDay, cleanTime);
      mergedData.type = 'weekly_scheduled_announcement';
      mergedData.mode = 'weekly';
      mergedData.schedule = 'Recurring';
      mergedData.isRepeatable = true;
      mergedData.isRecurring = true;
      mergedData.dayOfWeek = cleanDay;
      mergedData.time = cleanTime;
    } else {
      resolvedDate = parsedDate || new Date();
      mergedData.type = (mergedData.type as string) || 'one_time_scheduled_announcement';
      mergedData.mode = 'one_time';
      mergedData.schedule = 'One-time';
      mergedData.isRepeatable = false;
      mergedData.isRecurring = false;
    }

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
      date,
      time,
      day,
      dayOfWeek,
      iconUrl,
      category,
      targetRole,
      data,
    } = req.body;

    const resolvedTitle = title || header ? (title || header).trim() : undefined;
    const resolvedBody =
      body || description || subtext ? (body || description || subtext).trim() : undefined;
    const recurrenceFlag = this.resolveRecurrenceFlag(req.body);
    const weekday = normalizeWeekdayName(dayOfWeek) || normalizeWeekdayName(day);

    let parsedDate: Date | undefined;
    if (scheduledFor) {
      const d = new Date(scheduledFor);
      if (!isNaN(d.getTime())) parsedDate = d;
    } else if (date) {
      const d = new Date(`${String(date).trim()}T${String(time || '12:00').trim()}`);
      if (!isNaN(d.getTime())) parsedDate = d;
    }

    const notification = await this.scheduledNotificationService.update(id, {
      title: resolvedTitle,
      body: resolvedBody,
      scheduledFor: parsedDate,
      iconUrl,
      category,
      targetRole,
      isRecurring: recurrenceFlag,
      dayOfWeek: weekday,
      time: typeof time === 'string' && time.trim() ? time.trim() : undefined,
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
