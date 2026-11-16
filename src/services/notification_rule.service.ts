import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { getStorage } from 'firebase-admin/storage';
import { firebaseApp } from '../config/firebase';
import { logger } from '../shared/logger';
import { INotificationRuleRepository } from '../interfaces/repositories/notification_rule.repository.interface';
import { IScheduledNotificationRepository } from '../interfaces/repositories/scheduled_notification.repository.interface';
import {
  CreateNotificationRuleInput,
  UpdateNotificationRuleInput,
} from '../dtos/notification_rule.dto';
import { NotificationRule } from '../entities/notification_rule.entity';
import { ScheduledNotification } from '../entities/scheduled_notification.entity';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import {
  NOTIFICATION_ICONS,
  NOTIFICATION_TRIGGERS,
  NotificationIconItem,
  NotificationTriggerItem,
  findTriggerByNameOrKey,
  findTriggerByActionAndMethod,
} from '../constants/notification.constants';
import { getUpcomingCutoffDate, getNextWeeklyOccurrence } from '../helpers/order.helper';

export interface EnrichedNotificationRule extends NotificationRule {
  header: string;
  description: string;
  isRepeatable: boolean;
  mode: 'repeatable' | 'one_time' | 'weekly';
  scheduledFor: Date | null;
  isSent: boolean;
  scheduledNotificationId: string | null;
  day: number;
  hours: number;
  min: number;
  dayOfWeek?: string | null;
  time?: string | null;
  schedule?: string | null;
  type?: string | null;
}

export class NotificationRuleService {
  constructor(
    private readonly notificationRuleRepository: INotificationRuleRepository,
    private readonly scheduledNotificationRepository?: IScheduledNotificationRepository,
  ) {}

  private resolveDelayAndUnit(input: {
    scheduleDelay?: number;
    scheduleUnit?: 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks';
    day?: number | string;
    days?: number;
    hours?: number;
    min?: number;
    minutes?: number;
  }): {
    scheduleDelay?: number;
    scheduleUnit?: 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks';
  } {
    const numericDay = typeof input.day === 'number' ? input.day : undefined;
    const hasDropdownFields =
      numericDay !== undefined ||
      input.days !== undefined ||
      input.hours !== undefined ||
      input.min !== undefined ||
      input.minutes !== undefined;

    if (hasDropdownFields && (!input.scheduleDelay || input.scheduleDelay === 0)) {
      const d = numericDay ?? input.days ?? 0;
      const h = input.hours ?? 0;
      const m = input.min ?? input.minutes ?? 0;

      if (m > 0 && (d > 0 || h > 0)) {
        return { scheduleDelay: d * 1440 + h * 60 + m, scheduleUnit: 'minutes' };
      }
      if (h > 0 && d > 0) {
        return { scheduleDelay: d * 24 + h, scheduleUnit: 'hours' };
      }
      if (d > 0) {
        return { scheduleDelay: d, scheduleUnit: 'days' };
      }
      if (h > 0) {
        return { scheduleDelay: h, scheduleUnit: 'hours' };
      }
      if (m > 0) {
        return { scheduleDelay: m, scheduleUnit: 'minutes' };
      }
      return { scheduleDelay: 0, scheduleUnit: 'minutes' };
    }

    return {
      scheduleDelay: input.scheduleDelay,
      scheduleUnit: input.scheduleUnit,
    };
  }

  private decomposeDelay(
    scheduleDelay: number,
    scheduleUnit: string,
  ): { day: number; hours: number; min: number } {
    const delay = Math.max(0, scheduleDelay || 0);
    const unit = (scheduleUnit || 'minutes').toLowerCase();
    let totalMinutes = delay;
    if (unit.startsWith('week')) totalMinutes = delay * 7 * 1440;
    else if (unit.startsWith('day')) totalMinutes = delay * 1440;
    else if (unit.startsWith('hour')) totalMinutes = delay * 60;
    else if (unit.startsWith('sec')) totalMinutes = Math.round(delay / 60);

    const day = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const min = totalMinutes % 60;
    return { day, hours, min };
  }

  private parseScheduledDateTime(
    scheduledFor?: string | number | Date | null,
    dateStr?: string | null,
    timeStr?: string | null,
  ): Date | null {
    const getNyIsoOffset = (probeDate: Date = new Date()): string => {
      const offsetParts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        timeZoneName: 'longOffset',
      }).formatToParts(probeDate);
      const tzOffsetRaw = offsetParts.find((p) => p.type === 'timeZoneName')?.value || 'GMT-05:00';
      return tzOffsetRaw.replace('GMT', '') || '-05:00';
    };

    if (scheduledFor instanceof Date) {
      return isNaN(scheduledFor.getTime()) ? null : scheduledFor;
    }

    if (typeof scheduledFor === 'number') {
      const d = new Date(scheduledFor);
      return isNaN(d.getTime()) ? null : d;
    }

    let rawStr = typeof scheduledFor === 'string' ? scheduledFor.trim() : '';
    if (!rawStr && dateStr) {
      const cleanDate = dateStr.trim();
      let cleanTime = (timeStr || '21:00').trim();
      const amPmMatch = cleanTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
      if (amPmMatch) {
        let hr = parseInt(amPmMatch[1], 10);
        const mn = amPmMatch[2];
        const mer = amPmMatch[3].toUpperCase();
        if (mer === 'PM' && hr < 12) hr += 12;
        if (mer === 'AM' && hr === 12) hr = 0;
        cleanTime = `${String(hr).padStart(2, '0')}:${mn}:00`;
      } else if (/^\d{1,2}:\d{2}$/.test(cleanTime)) {
        cleanTime = `${cleanTime.padStart(5, '0')}:00`;
      }
      rawStr = `${cleanDate}T${cleanTime}`;
    }

    if (!rawStr) return null;

    // If naive YYYY-MM-DD HH:mm(:ss) or YYYY-MM-DDTHH:mm(:ss) without Z or timezone offset, interpret in America/New_York
    const normalized = rawStr.replace(' ', 'T');
    const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(normalized);
    if (!hasTz && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(normalized)) {
      const withSec = normalized.length === 16 ? `${normalized}:00` : normalized;
      const tempProbe = new Date(`${withSec}Z`);
      const offset = getNyIsoOffset(isNaN(tempProbe.getTime()) ? new Date() : tempProbe);
      const nyDate = new Date(`${withSec}${offset}`);
      if (!isNaN(nyDate.getTime())) return nyDate;
    }

    const parsed = new Date(rawStr);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  private enrichRule(
    rule: NotificationRule,
    linkedScheduled?: ScheduledNotification | null,
  ): EnrichedNotificationRule {
    const linkedData = (linkedScheduled?.data as Record<string, unknown> | null) || {};
    const isOneTime =
      rule.action === '/api/v1/scheduled-notifications' &&
      (Boolean(rule.trigger?.toLowerCase().includes('one-time')) ||
        linkedData.isRepeatable === false ||
        linkedData.type === 'one_time_scheduled_announcement');

    const isWeekly = rule.action === '/api/v1/scheduled-notifications' && !isOneTime;

    const { day, hours, min } = this.decomposeDelay(rule.scheduleDelay, rule.scheduleUnit);

    const dayOfWeek =
      typeof linkedData.dayOfWeek === 'string'
        ? linkedData.dayOfWeek
        : rule.trigger && rule.trigger.includes('Every ')
          ? rule.trigger.split('Every ')[1]?.split(' ')[0] || null
          : null;

    const time =
      typeof linkedData.time === 'string'
        ? linkedData.time
        : rule.trigger && rule.trigger.includes(' at ')
          ? rule.trigger.split(' at ')[1]?.split(' ')[0] || null
          : null;

    return {
      ...rule,
      header: rule.title,
      description: rule.subtext,
      isRepeatable: !isOneTime,
      mode: isOneTime ? 'one_time' : isWeekly ? 'weekly' : 'repeatable',
      scheduledFor: linkedScheduled?.scheduledFor || null,
      isSent: linkedScheduled ? linkedScheduled.isSent : false,
      scheduledNotificationId: linkedScheduled?.id || null,
      day,
      hours,
      min,
      dayOfWeek: dayOfWeek || null,
      time: time || null,
      schedule: isOneTime ? 'One-time' : isWeekly ? 'Recurring' : null,
      type: rule.action === '/api/v1/scheduled-notifications' ? 'Schedule' : 'Trigger',
    };
  }

  private async findLinkedScheduledNotification(
    ruleId: string,
  ): Promise<ScheduledNotification | null> {
    if (!this.scheduledNotificationRepository) return null;
    const allScheduled = await this.scheduledNotificationRepository.getAll();
    return (
      allScheduled.find((item) => {
        const d = item.data as Record<string, unknown> | null;
        return d && d.ruleId === ruleId;
      }) || null
    );
  }

  async createRule(input: CreateNotificationRuleInput): Promise<EnrichedNotificationRule> {
    const resolvedTitle = (input.title || input.header || '').trim();
    const resolvedSubtext = (input.subtext || input.description || input.body || '').trim();

    let action = input.action || undefined;
    let httpMethod = input.httpMethod ? input.httpMethod.toUpperCase() : undefined;
    let trigger = input.trigger || undefined;
    let targetStatus = input.targetStatus || undefined;
    let category = input.category || undefined;

    const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const isDayString =
      typeof input.day === 'string' && WEEKDAYS.includes(input.day.trim().toLowerCase());
    const dayOfWeekName =
      input.dayOfWeek || (isDayString ? (input.day as string).trim() : undefined);

    const { scheduleDelay, scheduleUnit } = this.resolveDelayAndUnit(input);
    const parsedScheduledFor = this.parseScheduledDateTime(
      input.scheduledFor,
      input.date,
      input.time,
    );

    const isExplicitOneTime =
      input.isRepeatable === false ||
      input.mode === 'one_time' ||
      input.mode === 'scheduled' ||
      input.mode === 'datetime' ||
      (typeof input.schedule === 'string' && input.schedule.toLowerCase().includes('one')) ||
      Boolean(trigger?.toLowerCase().includes('one-time'));

    const isWeeklySchedule =
      !isExplicitOneTime &&
      (Boolean(dayOfWeekName) ||
        (typeof input.schedule === 'string' && input.schedule.toLowerCase().includes('recur')) ||
        input.mode === 'weekly' ||
        (typeof input.type === 'string' &&
          input.type.toLowerCase() === 'schedule' &&
          !input.date &&
          !parsedScheduledFor));

    if (isWeeklySchedule) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      const cleanDay = dayOfWeekName
        ? dayOfWeekName.charAt(0).toUpperCase() + dayOfWeekName.slice(1).toLowerCase()
        : 'Sunday';
      const cleanTime = (input.time || '12:00').trim();
      trigger = trigger || `Weekly Scheduled Announcement (Every ${cleanDay} at ${cleanTime} ET)`;
      category = category || 'deliveryReminders';
    } else if (isExplicitOneTime && !action) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      trigger = trigger || 'One-Time Scheduled Announcement (No Trigger)';
      category = category || 'deliveryReminders';
    }

    if (trigger) {
      const matched = findTriggerByNameOrKey(trigger);
      if (matched) {
        action = action || matched.action;
        httpMethod = httpMethod || matched.httpMethod.toUpperCase();
        trigger = matched.name;
        targetStatus = targetStatus || matched.targetStatus;
        category = category || matched.category;
      }
    } else if (action && httpMethod) {
      const matched = findTriggerByActionAndMethod(action, httpMethod, targetStatus);
      if (matched) {
        trigger = matched.name;
        targetStatus = targetStatus || matched.targetStatus;
        category = category || matched.category;
      }
    }

    if (!action) {
      throw new BadRequestError('Unable to determine endpoint action for notification rule');
    }

    const isOneTime =
      isExplicitOneTime || (action === '/api/v1/scheduled-notifications' && !isWeeklySchedule);

    if (isOneTime && !trigger) {
      trigger = 'One-Time Scheduled Announcement (No Trigger)';
    }

    const createdRule = await this.notificationRuleRepository.create({
      title: resolvedTitle,
      subtext: resolvedSubtext,
      trigger: trigger || null,
      action,
      httpMethod: (httpMethod || 'POST').toUpperCase(),
      timing: input.timing || 'after',
      scheduleDelay: scheduleDelay ?? 0,
      scheduleUnit: scheduleUnit || 'minutes',
      iconUrl: input.iconUrl || null,
      targetStatus: targetStatus || null,
      category: category || 'orderUpdates',
      notificationCode: input.notificationCode || undefined,
    });

    let createdScheduled: ScheduledNotification | null = null;
    if (this.scheduledNotificationRepository) {
      if (isWeeklySchedule) {
        const cleanDay = dayOfWeekName
          ? dayOfWeekName.charAt(0).toUpperCase() + dayOfWeekName.slice(1).toLowerCase()
          : 'Sunday';
        const cleanTime = (input.time || '12:00').trim();
        const scheduledForDate = getNextWeeklyOccurrence(cleanDay, cleanTime);

        createdScheduled = await this.scheduledNotificationRepository.create({
          title: resolvedTitle,
          body: resolvedSubtext,
          scheduledFor: scheduledForDate,
          data: {
            ruleId: createdRule.id,
            notificationCode: createdRule.notificationCode,
            iconUrl: createdRule.iconUrl || null,
            imageUrl: createdRule.iconUrl || null,
            category: createdRule.category || 'deliveryReminders',
            targetRole: 'customer',
            type: 'weekly_scheduled_announcement',
            isRepeatable: true,
            dayOfWeek: cleanDay,
            time: cleanTime,
          },
        });
      } else if (isOneTime) {
        let scheduledForDate: Date;
        if (parsedScheduledFor) {
          scheduledForDate = parsedScheduledFor;
        } else {
          const cutoff = getUpcomingCutoffDate();
          const delayUnit = scheduleUnit || 'minutes';
          const delay = scheduleDelay || 0;
          let ms = delay * 60000;
          if (delayUnit === 'hours') ms = delay * 3600000;
          else if (delayUnit === 'days') ms = delay * 86400000;
          else if (delayUnit === 'weeks') ms = delay * 7 * 86400000;
          else if (delayUnit === 'seconds') ms = delay * 1000;

          if (input.timing === 'before') {
            scheduledForDate = new Date(cutoff.getTime() - ms);
          } else if (delay > 0) {
            scheduledForDate = new Date(Date.now() + ms);
          } else {
            scheduledForDate = cutoff;
          }
        }

        createdScheduled = await this.scheduledNotificationRepository.create({
          title: resolvedTitle,
          body: resolvedSubtext,
          scheduledFor: scheduledForDate,
          data: {
            ruleId: createdRule.id,
            notificationCode: createdRule.notificationCode,
            iconUrl: createdRule.iconUrl || null,
            imageUrl: createdRule.iconUrl || null,
            category: createdRule.category || 'deliveryReminders',
            targetRole: 'customer',
            type: 'one_time_scheduled_announcement',
            isRepeatable: false,
          },
        });
      }
    }

    return this.enrichRule(createdRule, createdScheduled);
  }

  async getAllRules(): Promise<EnrichedNotificationRule[]> {
    const rules = await this.notificationRuleRepository.findAll();
    if (!this.scheduledNotificationRepository) {
      return rules.map((r) => this.enrichRule(r, null));
    }

    const allScheduled = await this.scheduledNotificationRepository.getAll();
    const byRuleId = new Map<string, ScheduledNotification>();
    for (const item of allScheduled) {
      const d = item.data as Record<string, unknown> | null;
      if (d && typeof d.ruleId === 'string' && !byRuleId.has(d.ruleId)) {
        byRuleId.set(d.ruleId, item);
      }
    }

    return rules.map((r) => this.enrichRule(r, byRuleId.get(r.id) || null));
  }

  async getRuleById(id: string): Promise<EnrichedNotificationRule> {
    const rule = await this.notificationRuleRepository.findById(id);
    if (!rule) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
    const linked = await this.findLinkedScheduledNotification(id);
    return this.enrichRule(rule, linked);
  }

  async updateRule(
    id: string,
    input: UpdateNotificationRuleInput,
  ): Promise<EnrichedNotificationRule> {
    const existing = await this.notificationRuleRepository.findById(id);
    if (!existing) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }

    const resolvedTitle = input.title ?? input.header;
    const resolvedSubtext = input.subtext ?? input.description ?? input.body;
    const { scheduleDelay, scheduleUnit } = this.resolveDelayAndUnit(input);
    const parsedScheduledFor = this.parseScheduledDateTime(
      input.scheduledFor,
      input.date,
      input.time,
    );

    let action = input.action !== undefined ? input.action || undefined : existing.action;
    let httpMethod =
      input.httpMethod !== undefined
        ? input.httpMethod?.toUpperCase()
        : existing.httpMethod.toUpperCase();
    let trigger =
      input.trigger !== undefined ? input.trigger || undefined : existing.trigger || undefined;
    let targetStatus =
      input.targetStatus !== undefined
        ? input.targetStatus || undefined
        : existing.targetStatus || undefined;
    let category =
      input.category !== undefined ? input.category || undefined : existing.category || undefined;

    if (input.trigger) {
      const matched = findTriggerByNameOrKey(input.trigger);
      if (matched) {
        action = input.action || matched.action;
        httpMethod = input.httpMethod ? input.httpMethod.toUpperCase() : matched.httpMethod;
        trigger = matched.name;
        if (input.targetStatus === undefined && matched.targetStatus) {
          targetStatus = matched.targetStatus;
        }
        if (input.category === undefined && matched.category) {
          category = matched.category;
        }
      }
    }

    const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const isDayString =
      typeof input.day === 'string' && WEEKDAYS.includes(input.day.trim().toLowerCase());
    const dayOfWeekName =
      input.dayOfWeek || (isDayString ? (input.day as string).trim() : undefined);

    const isExplicitOneTime =
      input.isRepeatable === false ||
      input.mode === 'one_time' ||
      input.mode === 'scheduled' ||
      input.mode === 'datetime' ||
      (typeof input.schedule === 'string' && input.schedule.toLowerCase().includes('one')) ||
      Boolean(parsedScheduledFor);

    const isWeeklySchedule =
      !isExplicitOneTime &&
      (Boolean(dayOfWeekName) ||
        (typeof input.schedule === 'string' && input.schedule.toLowerCase().includes('recur')) ||
        input.mode === 'weekly' ||
        (typeof input.type === 'string' &&
          input.type.toLowerCase() === 'schedule' &&
          !input.date &&
          !parsedScheduledFor) ||
        (existing.action === '/api/v1/scheduled-notifications' &&
          Boolean(existing.trigger?.includes('Weekly Scheduled Announcement'))));

    if (isWeeklySchedule) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      const cleanDay = dayOfWeekName
        ? dayOfWeekName.charAt(0).toUpperCase() + dayOfWeekName.slice(1).toLowerCase()
        : 'Sunday';
      const cleanTime = (input.time || '12:00').trim();
      trigger =
        input.trigger || `Weekly Scheduled Announcement (Every ${cleanDay} at ${cleanTime} ET)`;
      category = category || 'deliveryReminders';
    } else if (isExplicitOneTime) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      trigger = input.trigger || 'One-Time Scheduled Announcement (No Trigger)';
    }

    const updateData: Partial<NotificationRule> = {
      ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
      ...(resolvedSubtext !== undefined ? { subtext: resolvedSubtext } : {}),
      ...(trigger !== undefined ? { trigger } : {}),
      ...(action !== undefined ? { action } : {}),
      ...(httpMethod !== undefined ? { httpMethod } : {}),
      ...(input.timing !== undefined ? { timing: input.timing } : {}),
      ...(scheduleDelay !== undefined ? { scheduleDelay } : {}),
      ...(scheduleUnit !== undefined ? { scheduleUnit } : {}),
      ...(input.iconUrl !== undefined ? { iconUrl: input.iconUrl } : {}),
      ...(targetStatus !== undefined ? { targetStatus } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(input.notificationCode !== undefined ? { notificationCode: input.notificationCode } : {}),
    };

    const updated = await this.notificationRuleRepository.update(id, updateData);
    if (!updated) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }

    let linkedScheduled = await this.findLinkedScheduledNotification(id);
    const isNowOneTime =
      !isWeeklySchedule &&
      (updated.action === '/api/v1/scheduled-notifications' ||
        Boolean(updated.trigger?.toLowerCase().includes('one-time')) ||
        isExplicitOneTime);

    if (this.scheduledNotificationRepository) {
      if (isWeeklySchedule) {
        const cleanDay = dayOfWeekName
          ? dayOfWeekName.charAt(0).toUpperCase() + dayOfWeekName.slice(1).toLowerCase()
          : (linkedScheduled?.data as Record<string, unknown> | null)?.dayOfWeek
            ? String((linkedScheduled?.data as Record<string, unknown>).dayOfWeek)
            : 'Sunday';
        const rawTime =
          input.time || (linkedScheduled?.data as Record<string, unknown> | null)?.time || '12:00';
        const cleanTime = String(rawTime).trim();
        const nextScheduledFor = getNextWeeklyOccurrence(cleanDay, cleanTime);

        const mergedData = {
          ...((linkedScheduled?.data as Record<string, unknown>) || {}),
          ruleId: updated.id,
          notificationCode: updated.notificationCode,
          iconUrl: updated.iconUrl || null,
          imageUrl: updated.iconUrl || null,
          category: updated.category || 'deliveryReminders',
          targetRole: 'customer',
          type: 'weekly_scheduled_announcement',
          isRepeatable: true,
          dayOfWeek: cleanDay,
          time: cleanTime,
        };

        if (linkedScheduled) {
          linkedScheduled = await this.scheduledNotificationRepository.update(linkedScheduled.id, {
            title: updated.title,
            body: updated.subtext,
            scheduledFor: nextScheduledFor,
            data: mergedData,
            isSent: false,
          });
        } else {
          linkedScheduled = await this.scheduledNotificationRepository.create({
            title: updated.title,
            body: updated.subtext,
            scheduledFor: nextScheduledFor,
            data: mergedData,
          });
        }
      } else if (isNowOneTime) {
        let nextScheduledFor = parsedScheduledFor || linkedScheduled?.scheduledFor || null;
        if (!nextScheduledFor) {
          const cutoff = getUpcomingCutoffDate();
          const delayUnit = updated.scheduleUnit || 'minutes';
          const delay = updated.scheduleDelay || 0;
          let ms = delay * 60000;
          if (delayUnit === 'hours') ms = delay * 3600000;
          else if (delayUnit === 'days') ms = delay * 86400000;
          else if (delayUnit === 'weeks') ms = delay * 7 * 86400000;
          else if (delayUnit === 'seconds') ms = delay * 1000;

          if (updated.timing === 'before') {
            nextScheduledFor = new Date(cutoff.getTime() - ms);
          } else if (delay > 0) {
            nextScheduledFor = new Date(Date.now() + ms);
          } else {
            nextScheduledFor = cutoff;
          }
        }

        const mergedData = {
          ...((linkedScheduled?.data as Record<string, unknown>) || {}),
          ruleId: updated.id,
          notificationCode: updated.notificationCode,
          iconUrl: updated.iconUrl || null,
          imageUrl: updated.iconUrl || null,
          category: updated.category || 'deliveryReminders',
          targetRole: 'customer',
          type: 'one_time_scheduled_announcement',
          isRepeatable: false,
        };

        if (linkedScheduled) {
          const shouldResetSent =
            parsedScheduledFor !== null && parsedScheduledFor.getTime() > Date.now();
          linkedScheduled = await this.scheduledNotificationRepository.update(linkedScheduled.id, {
            title: updated.title,
            body: updated.subtext,
            scheduledFor: nextScheduledFor,
            data: mergedData,
            ...(shouldResetSent ? { isSent: false } : {}),
          });
        } else {
          linkedScheduled = await this.scheduledNotificationRepository.create({
            title: updated.title,
            body: updated.subtext,
            scheduledFor: nextScheduledFor,
            data: mergedData,
          });
        }
      } else if (linkedScheduled && !linkedScheduled.isSent) {
        await this.scheduledNotificationRepository.delete([linkedScheduled.id]);
        linkedScheduled = null;
      }
    }

    return this.enrichRule(updated, linkedScheduled);
  }

  async deleteRule(id: string): Promise<void> {
    if (this.scheduledNotificationRepository) {
      const linked = await this.findLinkedScheduledNotification(id);
      if (linked) {
        await this.scheduledNotificationRepository.delete([linked.id]);
      }
    }
    const deleted = await this.notificationRuleRepository.delete(id);
    if (!deleted) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
  }

  getTriggers(): NotificationTriggerItem[] {
    return NOTIFICATION_TRIGGERS;
  }

  async getIcons(): Promise<NotificationIconItem[]> {
    if (!firebaseApp) {
      return NOTIFICATION_ICONS;
    }

    try {
      const bucket = getStorage().bucket();
      if (!bucket.name) {
        return NOTIFICATION_ICONS;
      }

      const cleanBucketName = bucket.name.replace(/^gs:\/\//, '');
      const [files] = await bucket.getFiles({ prefix: 'notification-icons/' });

      const validExtensions = new Set(['.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif', '.ico']);
      const predefinedMap = new Map(
        NOTIFICATION_ICONS.map((icon) => [icon.id.toLowerCase(), icon]),
      );

      const knownIconLabels: Record<string, { name: string; description: string }> = {
        calendar: {
          name: 'Calendar / Schedule',
          description: 'Calendar icon for delivery schedule and cutoff reminders',
        },
        cooler: {
          name: 'Cooler / Delivery',
          description: 'Cooler icon for packing, readiness, and delivery notices',
        },
        delivered: {
          name: 'Delivered',
          description: 'Delivered icon for completed drop-offs and order fulfillment',
        },
        new_items: {
          name: 'New Items',
          description: 'Icon for new items, seasonal arrivals, and catalog updates',
        },
        order_confirmed: {
          name: 'Order Confirmed',
          description: 'Checkmark icon for confirmed customer orders',
        },
        preparing: {
          name: 'Preparing / Packing',
          description: 'Box packing icon for order preparation updates',
        },
        source: {
          name: 'Farm / Producer',
          description: 'Farm / source icon for producer and fresh harvest updates',
        },
        truck: {
          name: 'Out for Delivery / Truck',
          description: 'Delivery truck icon for on-route orders',
        },
        error: {
          name: 'Alert / Warning',
          description: 'Alert icon for urgent warnings, cutoffs, and issues',
        },
        money: {
          name: 'Payment / Invoice',
          description: 'Payment icon for invoice, discount, and billing updates',
        },
      };

      const icons: NotificationIconItem[] = [];

      for (const file of files) {
        const relativePath = file.name.replace(/^notification-icons\//, '');
        if (!relativePath || relativePath.endsWith('/')) {
          continue;
        }

        const ext = path.extname(relativePath).toLowerCase();
        if (!validExtensions.has(ext)) {
          continue;
        }

        const rawId = path.basename(relativePath, ext);
        const cleanId = rawId
          .replace(/^(icon|info)_/i, '')
          .replace(/\s+/g, '_')
          .toLowerCase();

        let token = file.metadata?.metadata?.firebaseStorageDownloadTokens;
        if (!token) {
          token = uuidv4();
          await file
            .setMetadata({
              metadata: {
                firebaseStorageDownloadTokens: token,
              },
            })
            .catch(() => null);
        }

        const encodedName = encodeURIComponent(file.name);
        const url = token
          ? `https://firebasestorage.googleapis.com/v0/b/${cleanBucketName}/o/${encodedName}?alt=media&token=${token}`
          : `https://storage.googleapis.com/${cleanBucketName}/${file.name}`;

        const predefined =
          knownIconLabels[cleanId] ||
          knownIconLabels[rawId.toLowerCase()] ||
          predefinedMap.get(cleanId) ||
          predefinedMap.get(rawId.toLowerCase());

        const name =
          predefined?.name ||
          cleanId.replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
        const description = predefined?.description || `${name} notification icon`;

        icons.push({
          id: cleanId,
          name,
          url,
          description,
        });
      }

      return icons.length > 0 ? icons : NOTIFICATION_ICONS;
    } catch (error) {
      logger.warn(
        `Failed to fetch notification icons from Firebase Storage: ${(error as Error).message}`,
      );
      return NOTIFICATION_ICONS;
    }
  }
}
