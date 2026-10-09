import { eq, and, lte } from 'drizzle-orm';
import { db, Transaction } from '../db/connection';
import { subscriptions, subscriptionItems, NewSubscription } from '../entities/subscription.entity';
import {
  ISubscriptionRepository,
  SubscriptionWithItems,
} from '../interfaces/repositories/subscription.repository.interface';
import { NotFoundError } from '../shared/errors/app-error';

export class SubscriptionRepository implements ISubscriptionRepository {
  async findActiveByUserId(userId: string): Promise<SubscriptionWithItems | null> {
    const sub = await db.query.subscriptions.findFirst({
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

  async findById(id: string): Promise<SubscriptionWithItems | null> {
    const sub = await db.query.subscriptions.findFirst({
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
    tx: Transaction = db as unknown as Transaction, // fallback to db if no tx
  ): Promise<SubscriptionWithItems> {
    const [created] = await tx.insert(subscriptions).values(subscription).returning();

    const itemsToInsert = items.map((item) => ({
      subscriptionId: created.id,
      productId: item.productId,
      quantity: item.quantity,
      price: item.price,
      cost: item.cost,
    }));

    if (itemsToInsert.length > 0) {
      await tx.insert(subscriptionItems).values(itemsToInsert);
    }

    const createdWithItems = await this.findById(created.id);
    if (!createdWithItems) throw new Error('Failed to retrieve created subscription');
    return createdWithItems;
  }

  async updateStatus(id: string, status: 'active' | 'skipped' | 'cancelled'): Promise<void> {
    await db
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
  ): Promise<SubscriptionWithItems> {
    await db.transaction(async (tx) => {
      // Delete existing items
      await tx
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
        await tx.insert(subscriptionItems).values(itemsToInsert);
      }

      await tx
        .update(subscriptions)
        .set({ updatedAt: new Date() })
        .where(eq(subscriptions.id, subscriptionId));
    });

    const updated = await this.findById(subscriptionId);
    if (!updated) throw new NotFoundError('Subscription not found after update');
    return updated;
  }
}
