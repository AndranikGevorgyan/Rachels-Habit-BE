import { ScheduledNotification, NewScheduledNotification } from '../../entities';

export interface IScheduledNotificationRepository {
  create(
    payload: Omit<NewScheduledNotification, 'id' | 'isSent' | 'createdAt' | 'updatedAt'>,
  ): Promise<ScheduledNotification>;
  getAll(): Promise<ScheduledNotification[]>;
  getPending(now: Date): Promise<ScheduledNotification[]>;
  markAsSent(ids: string[]): Promise<void>;
  delete(ids: string[]): Promise<void>;
}
