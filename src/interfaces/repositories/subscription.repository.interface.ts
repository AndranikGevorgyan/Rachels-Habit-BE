import {
  Subscription,
  NewSubscription,
  SubscriptionItem,
} from '../../entities/subscription.entity';
import { Transaction } from '../../db/connection';

export interface SubscriptionWithItems extends Subscription {
  items: SubscriptionItem[];
  orderCutoffDate?: Date | null;
}

export interface ISubscriptionRepository {
  findActiveByUserId(userId: string, tx?: Transaction): Promise<SubscriptionWithItems | null>;
  findActiveWeeklySubscriptions(cutoffDate: Date): Promise<SubscriptionWithItems[]>;
  findById(id: string, tx?: Transaction): Promise<SubscriptionWithItems | null>;
  create(
    subscription: NewSubscription,
    items: { productId: string; quantity: number; price: number; cost: number }[],
    tx?: Transaction,
  ): Promise<SubscriptionWithItems>;
  updateStatus(
    id: string,
    status: 'active' | 'skipped' | 'cancelled',
    tx?: Transaction,
  ): Promise<void>;
  updateNextDeliveryDate(id: string, date: Date, tx?: Transaction): Promise<void>;
  updateItems(
    subscriptionId: string,
    items: { productId: string; quantity: number; price: number; cost: number }[],
    tx?: Transaction,
  ): Promise<SubscriptionWithItems>;
}
