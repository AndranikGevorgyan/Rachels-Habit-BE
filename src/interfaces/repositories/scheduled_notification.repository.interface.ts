import { ScheduledNotification, NewScheduledNotification } from '../../entities';

export interface IScheduledNotificationRepository {
  create(
    payload: Omit<NewScheduledNotification, 'id' | 'isSent' | 'createdAt' | 'updatedAt'>,
  ): Promise<ScheduledNotification>;
  getAll(filter?: { isSent?: boolean }): Promise<ScheduledNotification[]>;
  findById(id: string): Promise<ScheduledNotification | null>;
  update(
    id: string,
    payload: Partial<Omit<NewScheduledNotification, 'id' | 'createdAt'>>,
  ): Promise<ScheduledNotification | null>;
  getPending(now: Date): Promise<ScheduledNotification[]>;
  markAsSent(ids: string[], sentAt?: Date): Promise<void>;
  delete(ids: string[]): Promise<void>;
}
