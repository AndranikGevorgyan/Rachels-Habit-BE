import { INotificationRuleRepository } from '../interfaces/repositories/notification_rule.repository.interface';
import {
  CreateNotificationRuleInput,
  UpdateNotificationRuleInput,
} from '../dtos/notification_rule.dto';
import { NotificationRule } from '../entities/notification_rule.entity';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import {
  NOTIFICATION_ICONS,
  NOTIFICATION_TRIGGERS,
  NotificationIconItem,
  NotificationTriggerItem,
  findTriggerByNameOrKey,
  findTriggerByActionAndMethod,
} from '../constants/notification.constants';

export class NotificationRuleService {
  constructor(private readonly notificationRuleRepository: INotificationRuleRepository) {}

  async createRule(input: CreateNotificationRuleInput): Promise<NotificationRule> {
    let action = input.action || undefined;
    let httpMethod = input.httpMethod ? input.httpMethod.toUpperCase() : undefined;
    let trigger = input.trigger || undefined;
    let targetStatus = input.targetStatus || undefined;
    let category = input.category || undefined;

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

    return this.notificationRuleRepository.create({
      title: input.title,
      subtext: input.subtext,
      trigger: trigger || null,
      action,
      httpMethod: (httpMethod || 'POST').toUpperCase(),
      timing: input.timing || 'after',
      scheduleDelay: input.scheduleDelay,
      scheduleUnit: input.scheduleUnit,
      iconUrl: input.iconUrl || null,
      targetStatus: targetStatus || null,
      category: category || 'orderUpdates',
      notificationCode: input.notificationCode || undefined,
    });
  }

  async getAllRules(): Promise<NotificationRule[]> {
    return this.notificationRuleRepository.findAll();
  }

  async getRuleById(id: string): Promise<NotificationRule> {
    const rule = await this.notificationRuleRepository.findById(id);
    if (!rule) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
    return rule;
  }

  async updateRule(id: string, input: UpdateNotificationRuleInput): Promise<NotificationRule> {
    const existing = await this.getRuleById(id);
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

    const updateData: Partial<NotificationRule> = {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.subtext !== undefined ? { subtext: input.subtext } : {}),
      ...(trigger !== undefined ? { trigger } : {}),
      ...(action !== undefined ? { action } : {}),
      ...(httpMethod !== undefined ? { httpMethod } : {}),
      ...(input.timing !== undefined ? { timing: input.timing } : {}),
      ...(input.scheduleDelay !== undefined ? { scheduleDelay: input.scheduleDelay } : {}),
      ...(input.scheduleUnit !== undefined ? { scheduleUnit: input.scheduleUnit } : {}),
      ...(input.iconUrl !== undefined ? { iconUrl: input.iconUrl } : {}),
      ...(targetStatus !== undefined ? { targetStatus } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(input.notificationCode !== undefined ? { notificationCode: input.notificationCode } : {}),
    };

    const updated = await this.notificationRuleRepository.update(id, updateData);
    if (!updated) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
    return updated;
  }

  async deleteRule(id: string): Promise<void> {
    const deleted = await this.notificationRuleRepository.delete(id);
    if (!deleted) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
  }

  getTriggers(): NotificationTriggerItem[] {
    return NOTIFICATION_TRIGGERS;
  }

  getIcons(): NotificationIconItem[] {
    return NOTIFICATION_ICONS;
  }
}
