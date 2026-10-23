import {
  ISubscriptionRepository,
  SubscriptionWithItems,
} from '../interfaces/repositories/subscription.repository.interface';
import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { OrderCreationService } from './order_creation.service';
import { CreateSubscriptionInput } from '../dtos/subscription.dto';
import { logger } from '../shared/logger';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { orderItems } from '../entities';
import { eq, and, inArray } from 'drizzle-orm';
import { getOrderCutoffDate } from '../helpers/order.helper';

export class SubscriptionService {
  constructor(
    private readonly subscriptionRepository: ISubscriptionRepository,
    private readonly productRepository: IProductRepository,
    private readonly orderCreationService: OrderCreationService,
    private readonly orderRepository: IOrderRepository,
  ) {}

  async createSubscription(
    userId: string,
    input: CreateSubscriptionInput,
  ): Promise<SubscriptionWithItems> {
    const existing = await this.subscriptionRepository.findActiveByUserId(userId);
    if (existing) {
      throw new BadRequestError('User already has an active subscription');
    }

    const itemsToSave = await this.prepareSubscriptionItems(input.items, input.type);

    const activeOrders = await this.orderRepository.findAll({ userId, active: true, limit: 1 });
    const activeOrder = activeOrders.data[0];

    const now = new Date();
    let nextDeliveryDate: Date;

    if (activeOrder && activeOrder.deliveryDate && new Date(activeOrder.deliveryDate) >= now) {
      // The customer already has an active order delivering on activeOrder.deliveryDate.
      // Next recurring delivery date must be the week after that one-time delivery (+ 7 days).
      nextDeliveryDate = new Date(activeOrder.deliveryDate);
      nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);
    } else {
      nextDeliveryDate = new Date();
      const currentDay = nextDeliveryDate.getDay();
      const daysUntilSaturday = (6 - currentDay + 7) % 7;
      nextDeliveryDate.setDate(now.getDate() + (daysUntilSaturday === 0 ? 7 : daysUntilSaturday));
    }
    nextDeliveryDate.setHours(12, 0, 0, 0);

    const result = await this.subscriptionRepository.create(
      {
        userId,
        distributorId: null,
        type: input.type,
        communicationChannel: null,
        status: 'active',
        nextDeliveryDate,
      },
      itemsToSave,
    );

    await this.syncActiveOrderFrequency(userId, input.items);

    return result;
  }

  async getUserActiveSubscription(userId: string): Promise<SubscriptionWithItems | null> {
    const sub = await this.subscriptionRepository.findActiveByUserId(userId);
    if (!sub) return null;
    return {
      ...sub,
      orderCutoffDate: getOrderCutoffDate(sub.nextDeliveryDate),
    };
  }

  async skipWeek(subscriptionId: string, userId: string): Promise<SubscriptionWithItems> {
    const sub = await this.subscriptionRepository.findById(subscriptionId);
    if (!sub || sub.userId !== userId) {
      throw new NotFoundError('Subscription not found');
    }
    if (sub.status !== 'active') {
      throw new BadRequestError('Cannot skip an inactive subscription');
    }

    const nextDeliveryDate = new Date(sub.nextDeliveryDate);
    const now = new Date();

    const diffTime = nextDeliveryDate.getTime() - now.getTime();
    if (diffTime <= 3 * 24 * 60 * 60 * 1000) {
      throw new BadRequestError('Cannot skip delivery within 3 days of the scheduled date');
    }

    nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);

    await this.subscriptionRepository.updateNextDeliveryDate(subscriptionId, nextDeliveryDate);

    const updated = await this.subscriptionRepository.findById(subscriptionId);
    return updated!;
  }

  async cancelSubscription(subscriptionId: string, userId: string): Promise<void> {
    const sub = await this.subscriptionRepository.findById(subscriptionId);
    if (!sub || sub.userId !== userId) {
      throw new NotFoundError('Subscription not found');
    }
    if (sub.status !== 'active') {
      throw new BadRequestError('Subscription is already inactive');
    }

    await this.subscriptionRepository.updateStatus(subscriptionId, 'cancelled');
    await this.syncActiveOrderFrequency(userId, []);
  }

  async updateSubscriptionItems(
    subscriptionId: string,
    userId: string,
    itemsInput: { productId: string; quantity: number }[],
  ): Promise<SubscriptionWithItems> {
    const sub = await this.subscriptionRepository.findById(subscriptionId);
    if (!sub || sub.userId !== userId) {
      throw new NotFoundError('Subscription not found');
    }
    if (sub.status !== 'active') {
      throw new BadRequestError('Cannot update an inactive subscription');
    }

    if (itemsInput.length === 0) {
      await this.subscriptionRepository.updateStatus(subscriptionId, 'cancelled');
      await this.subscriptionRepository.updateItems(subscriptionId, []);
      await this.syncActiveOrderFrequency(userId, []);
      return (await this.subscriptionRepository.findById(subscriptionId)) as SubscriptionWithItems;
    }

    // Verify products and fetch prices
    const itemsToSave = await this.prepareSubscriptionItems(itemsInput, sub.type);

    const result = await this.subscriptionRepository.updateItems(subscriptionId, itemsToSave);
    await this.syncActiveOrderFrequency(userId, itemsInput);

    // If customer has an active order delivering on or after current sub nextDeliveryDate,
    // advance subscription nextDeliveryDate to the week after that active order
    const activeOrders = await this.orderRepository.findAll({ userId, active: true, limit: 1 });
    const activeOrder = activeOrders.data[0];
    if (activeOrder && activeOrder.deliveryDate) {
      const activeDelivery = new Date(activeOrder.deliveryDate);
      if (new Date(sub.nextDeliveryDate) <= activeDelivery) {
        const nextDeliveryDate = new Date(activeDelivery);
        nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);
        nextDeliveryDate.setHours(12, 0, 0, 0);
        await this.subscriptionRepository.updateNextDeliveryDate(subscriptionId, nextDeliveryDate);
        return (await this.subscriptionRepository.findById(
          subscriptionId,
        )) as SubscriptionWithItems;
      }
    }

    return result;
  }

  async processWeeklySubscriptions(): Promise<number> {
    const upcomingSaturday = new Date();
    const currentDay = upcomingSaturday.getDay();
    const daysUntilSaturday = (6 - currentDay + 7) % 7;
    upcomingSaturday.setDate(
      upcomingSaturday.getDate() + daysUntilSaturday + (daysUntilSaturday === 0 ? 7 : 0),
    );
    upcomingSaturday.setHours(23, 59, 59, 999); // End of Saturday

    const subscriptions =
      await this.subscriptionRepository.findActiveWeeklySubscriptions(upcomingSaturday);
    let createdCount = 0;

    for (const sub of subscriptions) {
      if (sub.items.length === 0) continue;

      try {
        const nextSaturday = new Date(upcomingSaturday);
        nextSaturday.setHours(0, 0, 0, 0);

        const systemUser = {
          id: sub.userId,
          role: sub.type === 'standard' ? 'customer' : 'admin',
          permissions: ['manage:orders'],
        };

        await db.transaction(async (tx) => {
          await this.orderCreationService.createOrder(
            systemUser,
            {
              type: sub.type,
              customerId: sub.type === 'standard' ? sub.userId : undefined,
              distributorId: sub.distributorId || undefined,
              communicationChannel: sub.communicationChannel || undefined,
              deliveryDate: nextSaturday.toISOString(),
              items: sub.items.map((item) => ({
                productId: item.productId,
                quantity: item.quantity,
                frequency: 'weekly', // ensure they are generated as weekly
              })),
            },
            tx,
          );

          // Advance next delivery date by 7 days
          const newDeliveryDate = new Date(sub.nextDeliveryDate);
          newDeliveryDate.setDate(newDeliveryDate.getDate() + 7);
          await this.subscriptionRepository.updateNextDeliveryDate(sub.id, newDeliveryDate, tx);
        });

        createdCount++;
        logger.info(
          `Created weekly subscription order for ${sub.type === 'standard' ? 'user' : 'distributor'} ${sub.userId}`,
        );
      } catch (err) {
        logger.error(`Failed to process subscription for ${sub.userId}: ${(err as Error).message}`);
      }
    }

    return createdCount;
  }

  private async prepareSubscriptionItems(
    itemsInput: { productId: string; quantity: number }[],
    subscriptionType: 'standard' | 'distributor',
  ) {
    const productIds = itemsInput.map((i) => i.productId);
    const products = await this.productRepository.findByIds(productIds);
    const productMap = new Map(products.map((p) => [p.id, p]));

    const itemsToSave = [];
    for (const inputItem of itemsInput) {
      const product = productMap.get(inputItem.productId);
      if (!product) {
        throw new NotFoundError(`Product ${inputItem.productId} not found`);
      }

      itemsToSave.push({
        productId: inputItem.productId,
        quantity: inputItem.quantity,
        price: subscriptionType === 'distributor' ? 0 : product.sellingPrice,
        cost: 0,
      });
    }
    return itemsToSave;
  }

  private async syncActiveOrderFrequency(
    userId: string,
    subscriptionItems: { productId: string }[],
  ) {
    // Find active order
    const activeOrders = await this.orderRepository.findAll({ userId, active: true, limit: 1 });
    if (activeOrders.data.length === 0) return;

    const activeOrder = activeOrders.data[0];
    const subProductIds = subscriptionItems.map((i) => i.productId);

    // Set all items in active order to one_time first
    await db
      .update(orderItems)
      .set({ frequency: 'one_time' })
      .where(eq(orderItems.orderId, activeOrder.id));

    // Set matching items to weekly
    if (subProductIds.length > 0) {
      await db
        .update(orderItems)
        .set({ frequency: 'weekly' })
        .where(
          and(eq(orderItems.orderId, activeOrder.id), inArray(orderItems.productId, subProductIds)),
        );
    }
  }
}
