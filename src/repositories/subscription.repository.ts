import { eq, and, lte } from 'drizzle-orm';
import { db, Transaction } from '../db/connection';
import { subscriptions, subscriptionItems, NewSubscription } from '../entities/subscription.entity';
import {
  ISubscriptionRepository,
  SubscriptionWithItems,
} from '../interfaces/repositories/subscription.repository.interface';
import { NotFoundError } from '../shared/errors/app-error';

export class SubscriptionRepository implements ISubscriptionRepository {
  async findActiveByUserId(
    userId: string,
    tx?: Transaction,
  ): Promise<SubscriptionWithItems | null> {
    const exec = tx || db;
    const sub = await exec.query.subscriptions.findFirst({
      where: and(eq(subscriptions.userId, userId), eq(subscriptions.status, 'active')),
      with: {
        items: true,
      },
    });
    return sub || null;
  }

  async findActiveWeeklySubscriptions(cutoffDate: Date): Promise<SubscriptionWithItems[]> {
    return db.query.subscriptions.findMany({
      where: and(
        eq(subscriptions.status, 'active'),
        lte(subscriptions.nextDeliveryDate, cutoffDate),
      ),
      with: {
        items: true,
      },
    });
  }

  async findById(id: string, tx?: Transaction): Promise<SubscriptionWithItems | null> {
    const exec = tx || db;
    const sub = await exec.query.subscriptions.findFirst({
      where: eq(subscriptions.id, id),
      with: {
        items: true,
      },
    });
    return sub || null;
  }

  async create(
    subscription: NewSubscription,
    items: { productId: string; quantity: number; price: number; cost: number }[],
    tx?: Transaction,
  ): Promise<SubscriptionWithItems> {
    const runInTx = async (txClient: Transaction): Promise<SubscriptionWithItems> => {
      const [created] = await txClient.insert(subscriptions).values(subscription).returning();

      const itemsToInsert = items.map((item) => ({
        subscriptionId: created.id,
        productId: item.productId,
        quantity: item.quantity,
        price: item.price,
        cost: item.cost,
      }));

      if (itemsToInsert.length > 0) {
        await txClient.insert(subscriptionItems).values(itemsToInsert);
      }

      const createdWithItems = await this.findById(created.id, txClient);
      if (!createdWithItems) throw new Error('Failed to retrieve created subscription');
      return createdWithItems;
    };

    if (tx) {
      return runInTx(tx);
    }
    return db.transaction(runInTx);
  }

  async updateStatus(
    id: string,
    status: 'active' | 'skipped' | 'cancelled',
    tx?: Transaction,
  ): Promise<void> {
    const exec = tx || db;
    await exec
      .update(subscriptions)
      .set({ status, updatedAt: new Date() })
      .where(eq(subscriptions.id, id));
  }

  async updateNextDeliveryDate(id: string, date: Date, tx?: Transaction): Promise<void> {
    const exec = tx || db;
    await exec
      .update(subscriptions)
      .set({ nextDeliveryDate: date, updatedAt: new Date() })
      .where(eq(subscriptions.id, id));
  }

  async updateItems(
    subscriptionId: string,
    items: { productId: string; quantity: number; price: number; cost: number }[],
    tx?: Transaction,
  ): Promise<SubscriptionWithItems> {
    const runInTx = async (txClient: Transaction): Promise<SubscriptionWithItems> => {
      // Delete existing items
      await txClient
        .delete(subscriptionItems)
        .where(eq(subscriptionItems.subscriptionId, subscriptionId));

      // Insert new items
      const itemsToInsert = items.map((item) => ({
        subscriptionId,
        productId: item.productId,
        quantity: item.quantity,
        price: item.price,
        cost: item.cost,
      }));

      if (itemsToInsert.length > 0) {
        await txClient.insert(subscriptionItems).values(itemsToInsert);
      }

      await txClient
        .update(subscriptions)
        .set({ updatedAt: new Date() })
        .where(eq(subscriptions.id, subscriptionId));

      const updated = await this.findById(subscriptionId, txClient);
      if (!updated) throw new NotFoundError('Subscription not found after update');
      return updated;
    };

    if (tx) {
      return runInTx(tx);
    }
    return db.transaction(runInTx);
  }
}
