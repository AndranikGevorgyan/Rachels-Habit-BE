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
import {
  getUpcomingCutoffDate,
  getNextWeeklyOccurrence,
  normalizeWeekdayName,
  extractNyWeekdayAndTime,
} from '../helpers/order.helper';

export interface EnrichedNotificationRule extends NotificationRule {
  header: string;
  description: string;
  isRepeatable: boolean;
  mode: 'repeatable' | 'one_time' | 'weekly';
  scheduledFor: Date | null;
  isSent: boolean;
  lastSentAt: Date | null;
  scheduledNotificationId: string | null;
  day: number | string;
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
      let cleanTime = (timeStr || '21:00')
        .trim()
        .replace(/\s*(ET|EST|EDT)$/i, '')
        .trim();
      const amPmMatch = cleanTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
      if (amPmMatch) {
        let hr = parseInt(amPmMatch[1], 10);
        const mn = amPmMatch[2];
        const sec = amPmMatch[3] || '00';
        const mer = amPmMatch[4].toUpperCase();
        if (mer === 'PM' && hr < 12) hr += 12;
        if (mer === 'AM' && hr === 12) hr = 0;
        cleanTime = `${String(hr).padStart(2, '0')}:${mn}:${sec}`;
      } else if (/^\d{1,2}:\d{2}$/.test(cleanTime)) {
        cleanTime = `${cleanTime.padStart(5, '0')}:00`;
      } else if (/^\d{1,2}:\d{2}:\d{2}$/.test(cleanTime)) {
        cleanTime = cleanTime.length === 7 ? `0${cleanTime}` : cleanTime;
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

  private isScheduledAnnouncementRecord(item: ScheduledNotification): boolean {
    const d = item.data as Record<string, unknown> | null;
    if (!d) return false;

    // Exclude per-event trigger queue rows created by notificationTriggerMiddleware
    const hasSpecificRecipient =
      (typeof d.userId === 'string' && d.userId.trim() !== '') ||
      (typeof d.customerId === 'string' && d.customerId.trim() !== '') ||
      (typeof d.targetUserId === 'string' && d.targetUserId.trim() !== '');
    if (hasSpecificRecipient) return false;
    if (d.type === 'order' || d.type === 'system') return false;

    return (
      d.type === 'weekly_scheduled_announcement' ||
      d.type === 'one_time_scheduled_announcement' ||
      typeof d.isRepeatable === 'boolean'
    );
  }

  private pickPreferredLinkedNotification(
    candidates: ScheduledNotification[],
  ): ScheduledNotification | null {
    const broadcastCandidates = candidates.filter((c) => this.isScheduledAnnouncementRecord(c));
    if (broadcastCandidates.length === 0) return null;
    const sorted = [...broadcastCandidates].sort((a, b) => {
      const aPending = !a.isSent ? 1 : 0;
      const bPending = !b.isSent ? 1 : 0;
      if (aPending !== bPending) return bPending - aPending;

      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    return sorted[0];
  }

  private extractTriggerDayAndTime(trigger?: string | null): {
    dayOfWeek: string | null;
    time: string | null;
  } {
    if (!trigger) return { dayOfWeek: null, time: null };
    const dayMatch = trigger.match(/\bEvery\s+([A-Za-z]+)/i);
    const timeMatch = trigger.match(/\bat\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)/i);
    return {
      dayOfWeek: dayMatch ? normalizeWeekdayName(dayMatch[1]) || dayMatch[1] : null,
      time: timeMatch ? timeMatch[1].trim() : null,
    };
  }

  private classifyRuleKind(params: {
    input: Partial<CreateNotificationRuleInput & UpdateNotificationRuleInput>;
    dayOfWeekName?: string;
    parsedScheduledFor: Date | null;
    existing?: NotificationRule | null;
    existingLinked?: ScheduledNotification | null;
  }): 'weekly' | 'one_time' | 'trigger' {
    const { input, dayOfWeekName, parsedScheduledFor, existing, existingLinked } = params;
    const norm = (val?: string | null) => (typeof val === 'string' ? val.trim().toLowerCase() : '');

    const scheduleStr = norm(input.schedule);
    const modeStr = norm(input.mode);
    const typeStr = norm(input.type);
    const freqStr = norm(input.frequency);
    const recStr = norm(input.recurrence);
    const inputTriggerStr = norm(input.trigger);
    const inputActionStr = norm(input.action);

    const isScheduleRecurringStr = /recur|week|repeat/.test(scheduleStr);
    const isScheduleOneTimeStr = /one[\s_-]*time|once|single/.test(scheduleStr);
    const isFreqRecurring = /recur|week/.test(freqStr) || /recur|week/.test(recStr);
    const isFreqOneTime = /one[\s_-]*time|once/.test(freqStr) || /one[\s_-]*time|once/.test(recStr);
    const isModeRecurring = modeStr === 'weekly' || modeStr === 'recurring';
    const isModeOneTime =
      modeStr === 'one_time' ||
      modeStr === 'one-time' ||
      modeStr === 'datetime' ||
      modeStr === 'once';

    const isExistingScheduled = existing?.action === '/api/v1/scheduled-notifications';
    const existingLinkedData = (existingLinked?.data as Record<string, unknown> | null) || {};
    const existingLinkedIsWeekly =
      existingLinkedData.type === 'weekly_scheduled_announcement' ||
      existingLinkedData.isRepeatable === true ||
      existingLinkedData.isRepeatable === 'true' ||
      existingLinkedData.isRecurring === true ||
      existingLinkedData.mode === 'weekly' ||
      existingLinkedData.mode === 'recurring' ||
      (typeof existingLinkedData.schedule === 'string' &&
        /recur|week|repeat/i.test(existingLinkedData.schedule));
    const existingLinkedIsOneTime =
      existingLinkedData.type === 'one_time_scheduled_announcement' ||
      existingLinkedData.isRepeatable === false;
    const existingTriggerLooksWeekly = Boolean(
      existing?.trigger?.toLowerCase().includes('weekly scheduled announcement') ||
      existing?.trigger?.includes('Every '),
    );
    const existingIsWeekly =
      isExistingScheduled &&
      (existingLinkedIsWeekly || (!existingLinkedIsOneTime && existingTriggerLooksWeekly));
    const existingIsOneTime = isExistingScheduled && !existingIsWeekly;

    const matchedInputTrigger = input.trigger ? findTriggerByNameOrKey(input.trigger) : undefined;
    const isMatchedEventTrigger = Boolean(
      matchedInputTrigger && matchedInputTrigger.action !== '/api/v1/scheduled-notifications',
    );
    const isCustomNonScheduledAction = Boolean(
      inputActionStr && inputActionStr !== '/api/v1/scheduled-notifications',
    );
    const isScheduledTriggerLabel =
      inputTriggerStr.includes('one-time') ||
      inputTriggerStr.includes('weekly scheduled announcement') ||
      inputTriggerStr.includes('scheduled announcement');

    const hasStrongScheduleSignal =
      typeStr === 'schedule' ||
      modeStr === 'scheduled' ||
      inputActionStr === '/api/v1/scheduled-notifications' ||
      isScheduleRecurringStr ||
      isScheduleOneTimeStr ||
      isModeRecurring ||
      isModeOneTime ||
      isFreqRecurring ||
      isFreqOneTime ||
      input.isRecurring === true ||
      input.isRecurring === false ||
      Boolean(dayOfWeekName);

    const isExplicitEventTrigger =
      typeStr === 'trigger' ||
      modeStr === 'trigger' ||
      (!hasStrongScheduleSignal &&
        (isMatchedEventTrigger || isCustomNonScheduledAction) &&
        !isScheduledTriggerLabel);

    if (isExplicitEventTrigger) {
      return 'trigger';
    }

    const isScheduleContext =
      hasStrongScheduleSignal ||
      isExistingScheduled ||
      input.isRepeatable === false ||
      isScheduledTriggerLabel ||
      (!input.trigger && !input.action && (Boolean(parsedScheduledFor) || Boolean(input.date)));

    if (!isScheduleContext) {
      return 'trigger';
    }

    // Precedence for Schedule rules (Recurring vs One-Time):
    // 1. Explicit `schedule` string ("Recurring" vs "One-time") takes top priority
    if (isScheduleRecurringStr) return 'weekly';
    if (isScheduleOneTimeStr) return 'one_time';

    // 2. Explicit `isRecurring`, `mode`, `frequency`, or `recurrence`
    if (input.isRecurring === true || isModeRecurring || isFreqRecurring) return 'weekly';
    if (input.isRecurring === false || isModeOneTime || isFreqOneTime) return 'one_time';

    // 3. Explicit `isRepeatable` boolean (within a Schedule context)
    if (input.isRepeatable === true || modeStr === 'repeatable') return 'weekly';
    if (input.isRepeatable === false) return 'one_time';

    // 4. Explicit weekday provided in `day` or `dayOfWeek`
    if (dayOfWeekName) return 'weekly';

    // 5. Preserve existing rule kind on partial updates (e.g. editing title/time while form echoes scheduledFor)
    if (existingIsWeekly) return 'weekly';
    if (existingIsOneTime) return 'one_time';

    // 6. Creation fallback when only type='Schedule' or date/scheduledFor was supplied
    if (parsedScheduledFor || input.date) return 'one_time';
    if (typeStr === 'schedule') return 'weekly';
    return 'one_time';
  }

  private enrichRule(
    rule: NotificationRule,
    linkedScheduled?: ScheduledNotification | null,
  ): EnrichedNotificationRule {
    const isScheduledAction = rule.action === '/api/v1/scheduled-notifications';
    const broadcastLinked =
      isScheduledAction && linkedScheduled && this.isScheduledAnnouncementRecord(linkedScheduled)
        ? linkedScheduled
        : null;
    const linkedData = (broadcastLinked?.data as Record<string, unknown> | null) || {};

    const linkedIsWeekly =
      linkedData.type === 'weekly_scheduled_announcement' ||
      linkedData.isRepeatable === true ||
      linkedData.isRepeatable === 'true' ||
      linkedData.isRecurring === true ||
      linkedData.mode === 'weekly' ||
      linkedData.mode === 'recurring' ||
      (typeof linkedData.schedule === 'string' && /recur|week|repeat/i.test(linkedData.schedule));

    const linkedIsOneTime =
      linkedData.type === 'one_time_scheduled_announcement' ||
      linkedData.isRepeatable === false ||
      linkedData.isRecurring === false;

    const triggerLooksWeekly = Boolean(
      rule.trigger?.toLowerCase().includes('weekly scheduled announcement') ||
      rule.trigger?.includes('Every '),
    );
    const triggerLooksOneTime = Boolean(rule.trigger?.toLowerCase().includes('one-time'));

    const isWeekly =
      isScheduledAction &&
      (linkedIsWeekly || (!linkedIsOneTime && (triggerLooksWeekly || !triggerLooksOneTime)));
    const isOneTime = isScheduledAction && !isWeekly;

    const { day, hours, min } = this.decomposeDelay(rule.scheduleDelay, rule.scheduleUnit);
    const triggerParsed = this.extractTriggerDayAndTime(rule.trigger);

    const resolvedDayOfWeek = isWeekly
      ? normalizeWeekdayName(linkedData.dayOfWeek) ||
        triggerParsed.dayOfWeek ||
        (broadcastLinked?.scheduledFor
          ? extractNyWeekdayAndTime(new Date(broadcastLinked.scheduledFor)).dayOfWeek
          : null)
      : null;

    const resolvedTime = isScheduledAction
      ? typeof linkedData.time === 'string' && linkedData.time.trim()
        ? linkedData.time.trim()
        : triggerParsed.time ||
          (isWeekly && broadcastLinked?.scheduledFor
            ? extractNyWeekdayAndTime(new Date(broadcastLinked.scheduledFor)).time
            : null)
      : null;

    const ruleLastSentAt = rule.lastSentAt ? new Date(rule.lastSentAt) : null;
    const linkedLastSentAt = broadcastLinked?.lastSentAt
      ? new Date(broadcastLinked.lastSentAt)
      : null;
    const resolvedLastSentAt =
      ruleLastSentAt && linkedLastSentAt
        ? ruleLastSentAt.getTime() >= linkedLastSentAt.getTime()
          ? ruleLastSentAt
          : linkedLastSentAt
        : ruleLastSentAt || linkedLastSentAt || null;

    return {
      ...rule,
      header: rule.title,
      description: rule.subtext,
      isRepeatable: !isOneTime,
      mode: isOneTime ? 'one_time' : isWeekly ? 'weekly' : 'repeatable',
      scheduledFor: broadcastLinked?.scheduledFor || null,
      isSent: broadcastLinked ? broadcastLinked.isSent : false,
      lastSentAt: resolvedLastSentAt,
      scheduledNotificationId: broadcastLinked?.id || null,
      day: isWeekly && resolvedDayOfWeek ? resolvedDayOfWeek : day,
      hours,
      min,
      dayOfWeek: resolvedDayOfWeek,
      time: resolvedTime,
      schedule: isOneTime ? 'One-time' : isWeekly ? 'Recurring' : null,
      type: isScheduledAction ? 'Schedule' : 'Trigger',
    };
  }

  private async findAllLinkedScheduledNotifications(
    ruleId: string,
  ): Promise<ScheduledNotification[]> {
    if (!this.scheduledNotificationRepository) return [];
    const allScheduled = await this.scheduledNotificationRepository.getAll();
    return allScheduled.filter((item) => {
      const d = item.data as Record<string, unknown> | null;
      return d && d.ruleId === ruleId && this.isScheduledAnnouncementRecord(item);
    });
  }

  private async findLinkedScheduledNotification(
    ruleId: string,
  ): Promise<ScheduledNotification | null> {
    const matches = await this.findAllLinkedScheduledNotifications(ruleId);
    return this.pickPreferredLinkedNotification(matches);
  }

  async createRule(input: CreateNotificationRuleInput): Promise<EnrichedNotificationRule> {
    const resolvedTitle = (input.title || input.header || '').trim();
    const resolvedSubtext = (input.subtext || input.description || input.body || '').trim();

    let action = input.action || undefined;
    let httpMethod = input.httpMethod ? input.httpMethod.toUpperCase() : undefined;
    let trigger = input.trigger || undefined;
    let targetStatus = input.targetStatus || undefined;
    let category = input.category || undefined;

    const dayOfWeekName = normalizeWeekdayName(input.dayOfWeek) || normalizeWeekdayName(input.day);

    const { scheduleDelay, scheduleUnit } = this.resolveDelayAndUnit(input);
    const parsedScheduledFor = this.parseScheduledDateTime(
      input.scheduledFor,
      input.date,
      input.time,
    );

    const ruleKind = this.classifyRuleKind({
      input,
      dayOfWeekName,
      parsedScheduledFor,
    });
    const isWeeklySchedule = ruleKind === 'weekly';
    const isOneTime = ruleKind === 'one_time';

    const derivedFromDate = parsedScheduledFor ? extractNyWeekdayAndTime(parsedScheduledFor) : null;
    const weeklyDay = dayOfWeekName || derivedFromDate?.dayOfWeek || 'Sunday';
    const weeklyTime =
      (typeof input.time === 'string' && input.time.trim()) || derivedFromDate?.time || '12:00';

    if (isWeeklySchedule) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      trigger = `Weekly Scheduled Announcement (Every ${weeklyDay} at ${weeklyTime} ET)`;
      targetStatus = undefined;
      category = category || 'deliveryReminders';
    } else if (isOneTime) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      trigger = 'One-Time Scheduled Announcement (No Trigger)';
      targetStatus = undefined;
      category = category || 'deliveryReminders';
    } else if (trigger) {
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
        const scheduledForDate = getNextWeeklyOccurrence(weeklyDay, weeklyTime);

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
            mode: 'weekly',
            schedule: 'Recurring',
            isRepeatable: true,
            isRecurring: true,
            dayOfWeek: weeklyDay,
            time: weeklyTime,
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
            mode: 'one_time',
            schedule: 'One-time',
            isRepeatable: false,
            isRecurring: false,
            ...(typeof input.time === 'string' && input.time.trim()
              ? { time: input.time.trim() }
              : {}),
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
    const groupedByRuleId = new Map<string, ScheduledNotification[]>();
    for (const item of allScheduled) {
      if (!this.isScheduledAnnouncementRecord(item)) continue;
      const d = item.data as Record<string, unknown> | null;
      if (d && typeof d.ruleId === 'string') {
        const list = groupedByRuleId.get(d.ruleId) || [];
        list.push(item);
        groupedByRuleId.set(d.ruleId, list);
      }
    }

    return rules.map((r) => {
      const linked =
        r.action === '/api/v1/scheduled-notifications'
          ? this.pickPreferredLinkedNotification(groupedByRuleId.get(r.id) || [])
          : null;
      return this.enrichRule(r, linked);
    });
  }

  async getRuleById(id: string): Promise<EnrichedNotificationRule> {
    const rule = await this.notificationRuleRepository.findById(id);
    if (!rule) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
    const linked =
      rule.action === '/api/v1/scheduled-notifications'
        ? await this.findLinkedScheduledNotification(id)
        : null;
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

    let linkedScheduled = await this.findLinkedScheduledNotification(id);
    const existingLinkedData = (linkedScheduled?.data as Record<string, unknown> | null) || {};
    const existingTriggerParsed = this.extractTriggerDayAndTime(existing.trigger);

    const resolvedTitle = input.title ?? input.header;
    const resolvedSubtext = input.subtext ?? input.description ?? input.body;
    const { scheduleDelay, scheduleUnit } = this.resolveDelayAndUnit(input);
    const parsedScheduledFor = this.parseScheduledDateTime(
      input.scheduledFor,
      input.date,
      input.time,
    );

    const dayOfWeekName = normalizeWeekdayName(input.dayOfWeek) || normalizeWeekdayName(input.day);

    const ruleKind = this.classifyRuleKind({
      input,
      dayOfWeekName,
      parsedScheduledFor,
      existing,
      existingLinked: linkedScheduled,
    });
    const isWeeklySchedule = ruleKind === 'weekly';
    const isNowOneTime = ruleKind === 'one_time';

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

    const fallbackDateForWeekly = parsedScheduledFor || linkedScheduled?.scheduledFor || null;
    const derivedFromDate = fallbackDateForWeekly
      ? extractNyWeekdayAndTime(new Date(fallbackDateForWeekly))
      : null;

    const weeklyDay =
      dayOfWeekName ||
      normalizeWeekdayName(existingLinkedData.dayOfWeek) ||
      existingTriggerParsed.dayOfWeek ||
      derivedFromDate?.dayOfWeek ||
      'Sunday';

    const weeklyTime =
      (typeof input.time === 'string' && input.time.trim()) ||
      (typeof existingLinkedData.time === 'string' && existingLinkedData.time.trim()) ||
      existingTriggerParsed.time ||
      derivedFromDate?.time ||
      '12:00';

    if (isWeeklySchedule) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      trigger = `Weekly Scheduled Announcement (Every ${weeklyDay} at ${weeklyTime} ET)`;
      targetStatus = undefined;
      category = category || 'deliveryReminders';
    } else if (isNowOneTime) {
      action = '/api/v1/scheduled-notifications';
      httpMethod = 'POST';
      trigger = 'One-Time Scheduled Announcement (No Trigger)';
      targetStatus = undefined;
      category = category || 'deliveryReminders';
    } else if (input.trigger) {
      const matched = findTriggerByNameOrKey(input.trigger);
      if (matched) {
        action = input.action || matched.action;
        httpMethod = input.httpMethod ? input.httpMethod.toUpperCase() : matched.httpMethod;
        trigger = matched.name;
        if (input.targetStatus === undefined) {
          targetStatus = matched.targetStatus;
        }
        if (input.category === undefined && matched.category) {
          category = matched.category;
        }
      }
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
      ...(isWeeklySchedule || isNowOneTime
        ? { targetStatus: null }
        : targetStatus !== undefined
          ? { targetStatus }
          : {}),
      ...(category !== undefined ? { category } : {}),
      ...(input.notificationCode !== undefined ? { notificationCode: input.notificationCode } : {}),
    };

    const updated = await this.notificationRuleRepository.update(id, updateData);
    if (!updated) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }

    if (this.scheduledNotificationRepository) {
      if (isWeeklySchedule) {
        const nextScheduledFor = getNextWeeklyOccurrence(weeklyDay, weeklyTime);

        const mergedData: Record<string, unknown> = {
          ...existingLinkedData,
          ruleId: updated.id,
          notificationCode: updated.notificationCode,
          iconUrl: updated.iconUrl || null,
          imageUrl: updated.iconUrl || null,
          category: updated.category || 'deliveryReminders',
          targetRole:
            typeof existingLinkedData.targetRole === 'string'
              ? existingLinkedData.targetRole
              : 'customer',
          type: 'weekly_scheduled_announcement',
          mode: 'weekly',
          schedule: 'Recurring',
          isRepeatable: true,
          isRecurring: true,
          dayOfWeek: weeklyDay,
          time: weeklyTime,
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

        const { dayOfWeek: _removedDayOfWeek, ...cleanedExistingData } = existingLinkedData;
        void _removedDayOfWeek;

        const mergedData: Record<string, unknown> = {
          ...cleanedExistingData,
          ruleId: updated.id,
          notificationCode: updated.notificationCode,
          iconUrl: updated.iconUrl || null,
          imageUrl: updated.iconUrl || null,
          category: updated.category || 'deliveryReminders',
          targetRole:
            typeof existingLinkedData.targetRole === 'string'
              ? existingLinkedData.targetRole
              : 'customer',
          type: 'one_time_scheduled_announcement',
          mode: 'one_time',
          schedule: 'One-time',
          isRepeatable: false,
          isRecurring: false,
          ...(typeof input.time === 'string' && input.time.trim()
            ? { time: input.time.trim() }
            : {}),
        };

        if (linkedScheduled) {
          const shouldResetSent =
            nextScheduledFor.getTime() > Date.now() ||
            existingLinkedData.type === 'weekly_scheduled_announcement';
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
      const linkedList = await this.findAllLinkedScheduledNotifications(id);
      if (linkedList.length > 0) {
        await this.scheduledNotificationRepository.delete(linkedList.map((item) => item.id));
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
