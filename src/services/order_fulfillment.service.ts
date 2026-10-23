import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IInventoryRepository } from '../interfaces/repositories/inventory.repository.interface';
import { ICoolerRepository } from '../interfaces/repositories/cooler.repository.interface';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';
import { OrderStatus, STANDARD_ORDER_TRANSITIONS } from '../shared/constants';
import { db } from '../db/connection';
import { logger } from '../shared/logger';

export class OrderFulfillmentService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly inventoryRepository: IInventoryRepository,
    private readonly coolerRepository: ICoolerRepository,
    private readonly cacheService?: ICacheService,
  ) {}

  private async invalidateOrderCache(orderId: string): Promise<void> {
    if (!this.cacheService) return;
    try {
      await this.cacheService.del(`order:${orderId}`);
    } catch (err) {
      logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
    }
  }

  async assignPacker(orderId: string, packerId: string | null): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    if (order.packingStartedAt) {
      throw new BadRequestError('Cannot change the assigned packer after packing has started.');
    }

    const updated = await this.orderRepository.update(orderId, { packerId });
    await this.invalidateOrderCache(orderId);
    return updated!;
  }

  private async validateAndReserveCooler(coolerId: string, order: OrderWithDetails): Promise<void> {
    const cooler = await this.coolerRepository.findById(coolerId);
    if (!cooler) {
      throw new NotFoundError(`Cooler with ID ${coolerId} not found`);
    }

    const customerUser = order.users.find((u) => u.role === 'customer');
    if (customerUser && cooler.customerId !== customerUser.id) {
      throw new BadRequestError(
        `Cooler '${cooler.coolerCode}' belongs to a different customer and cannot be assigned to this order`,
      );
    }

    const activeOrder = await this.orderRepository.findActiveOrderByCoolerId(coolerId, order.id);
    if (activeOrder) {
      throw new BadRequestError(
        `Cooler '${cooler.coolerCode}' is currently in use by order '${activeOrder.orderCode || activeOrder.id}'`,
      );
    }

    if (cooler.status !== 'IN_USE') {
      await this.coolerRepository.updateStatus(coolerId, 'IN_USE');
    }
  }

  async assignCooler(
    orderId: string,
    coolers: { coolerId: string; productIds: string[] }[],
  ): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    for (const assignment of coolers) {
      await this.validateAndReserveCooler(assignment.coolerId, order);
    }

    for (const assignment of coolers) {
      for (const productId of assignment.productIds) {
        await this.orderRepository.updateOrderItem(orderId, productId, {
          coolerId: assignment.coolerId,
        });
      }
    }

    if (!order.coolerId && coolers.length > 0) {
      await this.orderRepository.update(orderId, {
        coolerId: coolers[0].coolerId,
      });
    }

    const updated = await this.orderRepository.findById(orderId);
    await this.invalidateOrderCache(orderId);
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
    await this.invalidateOrderCache(orderId);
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

    const allowedNextStatuses = STANDARD_ORDER_TRANSITIONS[order.status as OrderStatus] || [];
    if (!allowedNextStatuses.includes('cooler_ready') && order.status !== 'packing') {
      throw new BadRequestError(`Cannot transition order from '${order.status}' to 'cooler_ready'`);
    }

    const updated = await this.orderRepository.update(orderId, {
      coolerReadyAt: new Date(),
      status: 'cooler_ready',
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    await this.invalidateOrderCache(orderId);
    return updated;
  }

  async setOrderLoaded(orderId: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    if (order.status === 'loaded' || order.status === 'on_route' || order.status === 'delivered') {
      return order; // Idempotent success
    }

    const allowedNextStatuses = STANDARD_ORDER_TRANSITIONS[order.status as OrderStatus] || [];
    if (!allowedNextStatuses.includes('loaded')) {
      throw new BadRequestError(`Cannot transition order from '${order.status}' to 'loaded'`);
    }

    const updated = await this.orderRepository.update(orderId, {
      loadedAt: new Date(),
      status: 'loaded',
    });
    if (!updated) throw new NotFoundError(`Order with ID ${orderId} not found`);
    await this.invalidateOrderCache(orderId);
    return updated;
  }

  async packOrderItem(
    orderId: string,
    productId: string,
    updateData: {
      coolerId?: string;
      inventoryRecordId?: string;
      packed?: boolean;
      picks?: { inventoryRecordId: string; quantity: number }[];
    },
  ): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const item = order.items.find((i) => i.productId === productId);
    if (!item)
      throw new NotFoundError(`Item with Product ID ${productId} not found in Order ${orderId}`);

    if (updateData.coolerId && updateData.coolerId !== item.coolerId) {
      await this.validateAndReserveCooler(updateData.coolerId, order);
    }

    // Determine normalized picks list
    let requestedPicks: { inventoryRecordId: string; quantity: number }[] = [];
    if (updateData.picks && updateData.picks.length > 0) {
      requestedPicks = updateData.picks;
    } else if (updateData.inventoryRecordId) {
      requestedPicks = [
        { inventoryRecordId: updateData.inventoryRecordId, quantity: item.quantity },
      ];
    }

    await db.transaction(async (tx) => {
      // 1. If item was previously packed with picks, restore previous quantities first (idempotent re-packing)
      if (item.picks && item.picks.length > 0) {
        for (const prevPick of item.picks) {
          const inv = await this.inventoryRepository.findById(prevPick.inventoryRecordId, tx);
          if (inv) {
            await this.inventoryRepository.update(
              inv.id,
              {
                quantity: inv.quantity + prevPick.quantity,
                status: 'in_stock',
              },
              tx,
            );
          }
        }
      } else if (item.inventoryRecordId) {
        const inv = await this.inventoryRepository.findById(item.inventoryRecordId, tx);
        if (inv) {
          await this.inventoryRepository.update(
            item.inventoryRecordId,
            { quantity: inv.quantity + item.quantity, status: 'in_stock' },
            tx,
          );
        }
      }

      let finalPicks: { inventoryRecordId: string; location: string; quantity: number }[] | null =
        null;

      // 2. Process new picks if provided
      if (requestedPicks.length > 0) {
        const totalPickedQty = requestedPicks.reduce((sum, p) => sum + p.quantity, 0);
        if (totalPickedQty !== item.quantity) {
          throw new BadRequestError(
            `Total picked quantity (${totalPickedQty}) must equal the ordered quantity (${item.quantity})`,
          );
        }

        finalPicks = [];

        for (const pick of requestedPicks) {
          const invRecord = await this.inventoryRepository.findById(pick.inventoryRecordId, tx);
          if (!invRecord) {
            throw new NotFoundError(`Inventory record ${pick.inventoryRecordId} not found`);
          }

          if (invRecord.status !== 'in_stock' || invRecord.quantity <= 0) {
            throw new BadRequestError(
              `Inventory at '${invRecord.location || 'unknown'}' is not currently in stock`,
            );
          }

          if (invRecord.quantity < pick.quantity) {
            throw new BadRequestError(
              `Insufficient stock at '${invRecord.location || 'unknown'}'. Available: ${invRecord.quantity}, requested: ${pick.quantity}`,
            );
          }

          const remainingQty = invRecord.quantity - pick.quantity;
          await this.inventoryRepository.update(
            invRecord.id,
            {
              quantity: remainingQty,
              status: remainingQty === 0 ? 'picked' : 'in_stock',
            },
            tx,
          );

          finalPicks.push({
            inventoryRecordId: invRecord.id,
            location: invRecord.location || 'Unknown',
            quantity: pick.quantity,
          });
        }
      }

      const updatedItem = await this.orderRepository.updateOrderItem(
        orderId,
        productId,
        {
          coolerId: updateData.coolerId !== undefined ? updateData.coolerId : item.coolerId,
          inventoryRecordId:
            finalPicks?.[0]?.inventoryRecordId ||
            updateData.inventoryRecordId ||
            item.inventoryRecordId,
          packed: updateData.packed !== undefined ? updateData.packed : true,
          picks: finalPicks || item.picks || null,
        },
        tx,
      );
      if (!updatedItem) throw new BadRequestError('Failed to update order item');

      if (!order.coolerId && updateData.coolerId) {
        await this.orderRepository.update(
          orderId,
          {
            coolerId: updateData.coolerId,
          },
          undefined,
          undefined,
          tx,
        );
      }

      // Update order status in time based on packing progress
      const isItemPacked = updateData.packed !== undefined ? updateData.packed : true;
      const allItemsPacked = order.items.every((i) =>
        i.productId === productId ? isItemPacked : i.packed,
      );
      const anyItemPacked = order.items.some((i) =>
        i.productId === productId ? isItemPacked : i.packed,
      );

      const now = new Date();
      if (allItemsPacked) {
        if (
          order.status !== 'cooler_ready' &&
          order.status !== 'loaded' &&
          order.status !== 'on_route' &&
          order.status !== 'delivered' &&
          order.status !== 'archived' &&
          order.status !== 'cancelled'
        ) {
          await this.orderRepository.update(
            orderId,
            {
              status: 'cooler_ready',
              coolerReadyAt: now,
              packingStartedAt: order.packingStartedAt || now,
            },
            undefined,
            undefined,
            tx,
          );
        }
      } else if (anyItemPacked) {
        if (order.status === 'requested') {
          await this.orderRepository.update(
            orderId,
            {
              status: 'packing',
              packingStartedAt: order.packingStartedAt || now,
            },
            undefined,
            undefined,
            tx,
          );
        } else if (order.status === 'cooler_ready') {
          await this.orderRepository.update(
            orderId,
            {
              status: 'packing',
            },
            undefined,
            undefined,
            tx,
          );
        }
      }
    });

    const updatedOrder = await this.orderRepository.findById(orderId);
    await this.invalidateOrderCache(orderId);
    return updatedOrder!;
  }

  async unpackOrderItem(orderId: string, productId: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const item = order.items.find((i) => i.productId === productId);
    if (!item)
      throw new NotFoundError(`Item with Product ID ${productId} not found in Order ${orderId}`);

    await db.transaction(async (tx) => {
      if (item.picks && item.picks.length > 0) {
        for (const pick of item.picks) {
          const inv = await this.inventoryRepository.findById(pick.inventoryRecordId, tx);
          if (inv) {
            await this.inventoryRepository.update(
              inv.id,
              {
                quantity: inv.quantity + pick.quantity,
                status: 'in_stock',
              },
              tx,
            );
          } else if (item.itemId) {
            await this.inventoryRepository.create(
              {
                itemId: item.itemId,
                quantity: pick.quantity,
                location: pick.location,
                status: 'in_stock',
              },
              tx,
            );
          }
        }
      } else if (item.inventoryRecordId) {
        const inv = await this.inventoryRepository.findById(item.inventoryRecordId, tx);
        if (inv) {
          await this.inventoryRepository.update(
            item.inventoryRecordId,
            { quantity: inv.quantity + item.quantity, status: 'in_stock' },
            tx,
          );
        }
      }

      const updatedItem = await this.orderRepository.updateOrderItem(
        orderId,
        productId,
        {
          coolerId: null,
          inventoryRecordId: null,
          packed: false,
          picks: null,
        },
        tx,
      );
      if (!updatedItem) throw new BadRequestError('Failed to unpack order item');

      const remainingCoolerItems = order.items.filter(
        (i) => i.productId !== productId && i.coolerId,
      );
      if (remainingCoolerItems.length === 0 && order.coolerId) {
        await this.orderRepository.update(
          orderId,
          {
            coolerId: null,
          },
          undefined,
          undefined,
          tx,
        );
      }

      // If the order was cooler_ready, revert status to packing since an item was unpacked
      if (order.status === 'cooler_ready') {
        await this.orderRepository.update(
          orderId,
          {
            status: 'packing',
          },
          undefined,
          undefined,
          tx,
        );
      }
    });

    const updatedOrder = await this.orderRepository.findById(orderId);
    await this.invalidateOrderCache(orderId);
    return updatedOrder!;
  }
}
