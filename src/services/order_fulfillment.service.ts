import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';
import { OrderStatus, STANDARD_ORDER_TRANSITIONS } from '../shared/constants';

export class OrderFulfillmentService {
  constructor(private readonly orderRepository: IOrderRepository) {}

  async assignPacker(orderId: string, packerId: string): Promise<OrderWithDetails> {
    const updated = await this.orderRepository.update(orderId, { packerId });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }

  async assignCooler(orderId: string, coolerId: string): Promise<OrderWithDetails> {
    const updated = await this.orderRepository.update(orderId, { coolerId });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }

  async startPacking(orderId: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const allowedNextStatuses = STANDARD_ORDER_TRANSITIONS[order.status as OrderStatus] || [];
    if (!allowedNextStatuses.includes('packing')) {
      throw new BadRequestError(`Cannot transition order from '${order.status}' to 'packing'`);
    }

    if (!order.packerId) {
      throw new BadRequestError(`Cannot start packing an order without assigning a packer first`);
    }

    const updated = await this.orderRepository.update(orderId, {
      packingStartedAt: new Date(),
      status: 'packing',
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }

  async setCoolerReady(orderId: string): Promise<OrderWithDetails> {
    const updated = await this.orderRepository.update(orderId, {
      coolerReadyAt: new Date(),
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }

  async setOrderLoaded(orderId: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const allowedNextStatuses = STANDARD_ORDER_TRANSITIONS[order.status as OrderStatus] || [];
    if (!allowedNextStatuses.includes('on_route')) {
      throw new BadRequestError(`Cannot transition order from '${order.status}' to 'on_route'`);
    }

    const updated = await this.orderRepository.update(orderId, {
      loadedAt: new Date(),
      status: 'on_route',
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }
}
