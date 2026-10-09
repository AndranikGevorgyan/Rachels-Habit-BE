import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IInventoryRepository } from '../interfaces/repositories/inventory.repository.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';
import { OrderStatus, STANDARD_ORDER_TRANSITIONS } from '../shared/constants';
import { db } from '../db/connection';

export class OrderFulfillmentService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly inventoryRepository: IInventoryRepository,
  ) {}

  async assignPacker(orderId: string, packerId: string | null): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    if (order.packingStartedAt) {
      throw new BadRequestError('Cannot change the assigned packer after packing has started.');
    }

    const updated = await this.orderRepository.update(orderId, { packerId });
    return updated!;
  }

  async assignCooler(
    orderId: string,
    coolers: { coolerId: string; productIds: string[] }[],
  ): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    for (const assignment of coolers) {
      for (const productId of assignment.productIds) {
        await this.orderRepository.updateOrderItem(orderId, productId, {
          coolerId: assignment.coolerId,
        });
      }
    }

    const updated = await this.orderRepository.findById(orderId);
    return updated!;
  }

  async startPacking(orderId: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    if (
      order.status === 'packing' ||
      order.status === 'cooler_ready' ||
      order.status === 'loaded' ||
      order.status === 'on_route' ||
      order.status === 'delivered'
    ) {
      return order; // Idempotent success
    }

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
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    if (
      order.status === 'cooler_ready' ||
      order.status === 'loaded' ||
      order.status === 'on_route' ||
      order.status === 'delivered'
    ) {
      return order; // Idempotent success
    }

    const updated = await this.orderRepository.update(orderId, {
      coolerReadyAt: new Date(),
      status: 'cooler_ready',
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }

  async setOrderLoaded(orderId: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    if (order.status === 'loaded' || order.status === 'on_route' || order.status === 'delivered') {
      return order; // Idempotent success
    }

    const allowedNextStatuses = STANDARD_ORDER_TRANSITIONS[order.status as OrderStatus] || [];
    if (!allowedNextStatuses.includes('on_route')) {
      throw new BadRequestError(`Cannot transition order from '${order.status}' to 'on_route'`);
    }

    const updated = await this.orderRepository.update(orderId, {
      loadedAt: new Date(),
      status: 'loaded',
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    return updated;
  }

  async packOrderItem(
    orderId: string,
    productId: string,
    updateData: { coolerId?: string; inventoryRecordId?: string; packed?: boolean },
  ): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const itemExists = order.items.some((i) => i.productId === productId);
    if (!itemExists)
      throw new NotFoundError(`Item with Product ID ${productId} not found in Order ${orderId}`);

    await db.transaction(async (tx) => {
      const updatedItem = await this.orderRepository.updateOrderItem(orderId, productId, updateData, tx);
      if (!updatedItem) throw new BadRequestError('Failed to update order item');

      if (updateData.inventoryRecordId) {
        await this.inventoryRepository.update(updateData.inventoryRecordId, { status: 'picked' }, tx);
      }
    });

    const updatedOrder = await this.orderRepository.findById(orderId);
    return updatedOrder!;
  }

  async unpackOrderItem(orderId: string, productId: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const item = order.items.find((i) => i.productId === productId);
    if (!item)
      throw new NotFoundError(`Item with Product ID ${productId} not found in Order ${orderId}`);

    await db.transaction(async (tx) => {
      if (item.inventoryRecordId) {
        await this.inventoryRepository.update(item.inventoryRecordId, { status: 'in_stock' }, tx);
      }

      const updatedItem = await this.orderRepository.updateOrderItem(
        orderId,
        productId,
        {
          coolerId: null,
          inventoryRecordId: null,
          packed: false,
        },
        tx,
      );
      if (!updatedItem) throw new BadRequestError('Failed to unpack order item');
    });

    const updatedOrder = await this.orderRepository.findById(orderId);
    return updatedOrder!;
  }
}
