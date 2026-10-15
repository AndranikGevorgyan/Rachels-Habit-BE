import { INotificationRuleRepository } from '../interfaces/repositories/notification_rule.repository.interface';
import {
  CreateNotificationRuleInput,
  UpdateNotificationRuleInput,
} from '../dtos/notification_rule.dto';
import { NotificationRule } from '../entities/notification_rule.entity';
import { NotFoundError } from '../shared/errors/app-error';

export class NotificationRuleService {
  constructor(private readonly notificationRuleRepository: INotificationRuleRepository) {}

  async createRule(input: CreateNotificationRuleInput): Promise<NotificationRule> {
    return this.notificationRuleRepository.create({
      title: input.title,
      subtext: input.subtext,
      action: input.action,
      httpMethod: input.httpMethod.toUpperCase(),
      scheduleDelay: input.scheduleDelay,
      scheduleUnit: input.scheduleUnit,
      notificationCode: input.notificationCode,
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
    const updateData = { ...input };
    if (updateData.httpMethod) {
      updateData.httpMethod = updateData.httpMethod.toUpperCase();
    }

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
}
