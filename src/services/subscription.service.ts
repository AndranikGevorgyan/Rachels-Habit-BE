import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { OrderCreationService } from './order_creation.service';
import { logger } from '../shared/logger';

export class SubscriptionService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly orderCreationService: OrderCreationService,
  ) {}

  async processWeeklySubscriptions(): Promise<number> {
    const subscriptions = await this.orderRepository.findActiveWeeklySubscriptions();
    let createdCount = 0;

    for (const sub of subscriptions) {
      try {
        const nextSaturday = new Date();
        const currentDay = nextSaturday.getDay();
        const daysUntilSaturday = (6 - currentDay + 7) % 7;
        nextSaturday.setDate(
          nextSaturday.getDate() + daysUntilSaturday + (daysUntilSaturday === 0 ? 7 : 0),
        );
        nextSaturday.setHours(0, 0, 0, 0);

        // System user for internal creation
        const systemUser = { id: sub.userId, role: 'system', permissions: ['manage:orders'] };

        await this.orderCreationService.createOrder(systemUser, {
          type: sub.type,
          customerId: sub.type === 'standard' ? sub.userId : undefined,
          distributorId: sub.distributorId || undefined,
          communicationChannel: sub.communicationChannel || undefined,
          deliveryDate: nextSaturday.toISOString(),
          items: sub.items,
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
}
