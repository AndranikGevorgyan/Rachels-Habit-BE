import { NotificationRule, NewNotificationRule } from '../../entities/notification_rule.entity';

export interface INotificationRuleRepository {
  create(data: NewNotificationRule): Promise<NotificationRule>;
  findAll(): Promise<NotificationRule[]>;
  findById(id: string): Promise<NotificationRule | null>;
  findByIdOrThrow(id: string): Promise<NotificationRule>;
  findByActionAndMethod(action: string, method: string): Promise<NotificationRule[]>;
  update(id: string, data: Partial<NewNotificationRule>): Promise<NotificationRule | null>;
  markAsSent(id: string, sentAt?: Date): Promise<NotificationRule | null>;
  delete(id: string): Promise<boolean>;
  findByCode?(code: string): Promise<NotificationRule | null>;
  generateNotificationCode?(): string;
}
