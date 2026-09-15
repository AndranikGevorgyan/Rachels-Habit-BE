import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { NotFoundError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';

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
    const updated = await this.orderRepository.update(orderId, {
      packingStartedAt: new Date(),
      status: 'packing'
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
    const updated = await this.orderRepository.update(orderId, {
      loadedAt: new Date(),
      status: 'on_route'
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }
}
