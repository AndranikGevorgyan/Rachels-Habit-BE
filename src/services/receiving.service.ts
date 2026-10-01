import { ValidateDeliveryInput } from '../dtos/receiving.dto';
import { ExpectedDelivery } from '../interfaces/repositories/receiving.repository.interface';

import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { IReceivingRepository } from '../interfaces/repositories/receiving.repository.interface';

export class ReceivingService {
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

    if (order.status === 'delivered') {
      throw new BadRequestError('This order has already been received');
    }

    // Ensure all items in the order are accounted for in the input
    const orderItemIds = order.items.map((i) => i.productId);
    const inputItemIds = input.items.map((i) => i.productId);

    for (const id of orderItemIds) {
      if (!inputItemIds.includes(id)) {
        throw new BadRequestError(`Missing validation for product ${id}`);
      }
    }

    for (const item of input.items) {
      const orderItem = order.items.find((i) => i.productId === item.productId);
      if (!orderItem) {
        throw new BadRequestError(`Product ${item.productId} is not part of this order`);
      }
    }

    await this.receivingRepository.markOrderReceived(orderId, input.items);
  }
}
