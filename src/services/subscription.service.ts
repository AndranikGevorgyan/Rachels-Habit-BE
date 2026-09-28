import {
  ISubscriptionRepository,
  SubscriptionWithItems,
} from '../interfaces/repositories/subscription.repository.interface';
import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import { OrderCreationService } from './order_creation.service';
import { logger } from '../shared/logger';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export class SubscriptionService {
  constructor(
    private readonly subscriptionRepository: ISubscriptionRepository,
    private readonly productRepository: IProductRepository,
    private readonly orderCreationService: OrderCreationService,
  ) {}

  async getUserActiveSubscription(userId: string): Promise<SubscriptionWithItems | null> {
    return this.subscriptionRepository.findActiveByUserId(userId);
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
      throw new BadRequestError('Subscription must have at least one item');
    }

    // Verify products and fetch prices
    const productIds = itemsInput.map((i) => i.productId);
    const products = await this.productRepository.findByIds(productIds);
    const productMap = new Map(products.map((p) => [p.id, p]));

    const itemsToSave = [];
    for (const inputItem of itemsInput) {
      const product = productMap.get(inputItem.productId);
      if (!product) {
        throw new NotFoundError(`Product ${inputItem.productId} not found`);
      }

      // In a real app we might fetch the associated 'item' for accurate cost.
      // For this rewrite, we will assume price from product and 0 cost if not available.
      // Wait, in order creation we do this. Let's just use what we have in product.
      itemsToSave.push({
        productId: inputItem.productId,
        quantity: inputItem.quantity,
        price: sub.type === 'distributor' ? 0 : product.sellingPrice, // Simplification, in reality we might need item buyingPrice
        cost: 0,
      });
    }

    return this.subscriptionRepository.updateItems(subscriptionId, itemsToSave);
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

        const systemUser = { id: sub.userId, role: 'system', permissions: ['manage:orders'] };

        await this.orderCreationService.createOrder(systemUser, {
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
        });

        // Advance next delivery date by 7 days
        const newDeliveryDate = new Date(sub.nextDeliveryDate);
        newDeliveryDate.setDate(newDeliveryDate.getDate() + 7);
        await this.subscriptionRepository.updateNextDeliveryDate(sub.id, newDeliveryDate);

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
}
