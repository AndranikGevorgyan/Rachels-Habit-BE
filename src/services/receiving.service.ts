import { ValidateDeliveryInput } from '../dtos/receiving.dto';
import {
  IReceivingService,
  ExpectedDelivery,
} from '../interfaces/services/receiving.service.interface';

import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { IReceivingRepository } from '../interfaces/repositories/receiving.repository.interface';

export class ReceivingService implements IReceivingService {
  constructor(
    private readonly receivingRepository: IReceivingRepository,
    private readonly orderRepository: IOrderRepository,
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

    const validatedProductIds = new Set(normalizedInputItems.map((i) => i.productId));
    for (const pid of orderProductIds) {
      if (!validatedProductIds.has(pid)) {
        throw new BadRequestError(`Missing validation for product ${pid}`);
      }
    }

    await this.receivingRepository.markOrderReceived(orderId, normalizedInputItems);
  }
}
