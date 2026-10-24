import { ValidateDeliveryInput } from '../dtos/receiving.dto';
import {
  IReceivingService,
  ExpectedDelivery,
} from '../interfaces/services/receiving.service.interface';

import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { IReceivingRepository } from '../interfaces/repositories/receiving.repository.interface';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { logger } from '../shared/logger';

export class ReceivingService implements IReceivingService {
  constructor(
    private readonly receivingRepository: IReceivingRepository,
    private readonly orderRepository: IOrderRepository,
    private readonly cacheService?: ICacheService,
  ) {}

  async getExpectedDeliveries(): Promise<ExpectedDelivery[]> {
    return this.receivingRepository.getExpectedDeliveries();
  }

  async validateDelivery(orderId: string, input: ValidateDeliveryInput): Promise<void> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError('Distributor order not found');
    }

    if (order.type !== 'distributor') {
      throw new BadRequestError('Only distributor orders can be received through this workflow');
    }

    if (order.status === 'cancelled' || order.status === 'archived') {
      throw new BadRequestError(`Cannot receive order with status '${order.status}'`);
    }

    if (order.validatedAt) {
      throw new BadRequestError('This order has already been received and validated');
    }

    // Ensure all items in the order are accounted for in the input
    const orderItems = order.items || [];
    if (orderItems.length === 0) {
      throw new BadRequestError('This order contains no items to receive');
    }

    const orderProductIds = new Set(orderItems.map((i) => i.productId));

    // Normalize input items to ensure valid productId is used (matching by productId or itemId)
    const normalizedInputItems = input.items.map((item) => {
      const matched = orderItems.find(
        (oi) => oi.productId === item.productId || (oi.itemId && oi.itemId === item.productId),
      );
      if (!matched) {
        throw new BadRequestError(`Product ${item.productId} is not part of this order`);
      }
      return {
        ...item,
        productId: matched.productId,
      };
    });

    // Prevent duplicate entries in input
    const uniqueInputProductIds = new Set(normalizedInputItems.map((i) => i.productId));
    if (uniqueInputProductIds.size !== normalizedInputItems.length) {
      throw new BadRequestError('Duplicate product entries found in validation input');
    }

    for (const pid of orderProductIds) {
      if (!uniqueInputProductIds.has(pid)) {
        throw new BadRequestError(`Missing validation for product ${pid}`);
      }
    }

    let priceDeduction = 0;
    const rejectedItemsToInsert: {
      orderId: string;
      productId: string;
      quantity: number;
      reasons: string[];
      evidenceUrls?: string[];
    }[] = [];

    for (const itemData of normalizedInputItems) {
      const matchedOrderItem = orderItems.find((oi) => oi.productId === itemData.productId);
      if (!matchedOrderItem) continue;

      if (itemData.status === 'rejected') {
        priceDeduction += matchedOrderItem.price * matchedOrderItem.quantity;
        rejectedItemsToInsert.push({
          orderId,
          productId: itemData.productId,
          quantity: matchedOrderItem.quantity,
          reasons: itemData.reasons || [],
          evidenceUrls: itemData.evidenceUrls || [],
        });
      }
    }

    const newTotalPrice =
      priceDeduction > 0 ? Math.max(0, order.totalPrice - priceDeduction) : undefined;

    await this.receivingRepository.markOrderReceived(orderId, normalizedInputItems, {
      newTotalPrice,
      rejectedItemsToInsert,
    });

    if (this.cacheService) {
      try {
        await this.cacheService.del(`order:${orderId}`);
      } catch (err) {
        logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
      }
    }
  }
}
