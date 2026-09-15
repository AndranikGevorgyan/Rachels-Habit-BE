import { NotFoundError } from '../shared/errors/app-error';
import { eq, and } from 'drizzle-orm';
import { db } from '../db/connection';
import {
  notificationRules,
  NotificationRule,
  NewNotificationRule,
} from '../entities/notification_rule.entity';
import { INotificationRuleRepository } from '../interfaces/repositories/notification_rule.repository.interface';

export class NotificationRuleRepository implements INotificationRuleRepository {
  async create(data: NewNotificationRule): Promise<NotificationRule> {
    const [result] = await db.insert(notificationRules).values(data).returning();
    return result;
  }

  async findAll(): Promise<NotificationRule[]> {
    return db.select().from(notificationRules).orderBy(notificationRules.createdAt);
  }

  async findById(id: string): Promise<NotificationRule | null> {
    const [result] = await db
      .select()
      .from(notificationRules)
      .where(eq(notificationRules.id, id))
      .limit(1);
    return result || null;
  }
  async findByIdOrThrow(id: string): Promise<NotificationRule> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }


  async findByActionAndMethod(action: string, method: string): Promise<NotificationRule[]> {
    return db
      .select()
      .from(notificationRules)
      .where(and(eq(notificationRules.action, action), eq(notificationRules.httpMethod, method)));
  }

  async update(id: string, data: Partial<NewNotificationRule>): Promise<NotificationRule | null> {
    const [result] = await db
      .update(notificationRules)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(notificationRules.id, id))
      .returning();
    return result || null;
  }

  async delete(id: string): Promise<boolean> {
    const [result] = await db
      .delete(notificationRules)
      .where(eq(notificationRules.id, id))
      .returning();
    return !!result;
  }
}
