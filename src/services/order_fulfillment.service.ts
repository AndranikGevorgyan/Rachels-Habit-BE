import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IInventoryRepository } from '../interfaces/repositories/inventory.repository.interface';
import { ICoolerRepository } from '../interfaces/repositories/cooler.repository.interface';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';
import { OrderStatus, STANDARD_ORDER_TRANSITIONS } from '../shared/constants';
import { db, Transaction } from '../db/connection';
import { logger } from '../shared/logger';
import { resolveItemPackedQuantity, restoreOrderItemPicks } from '../helpers/stock.helper';
import { ProductAvailabilityService } from './product_availability.service';

interface PackItemUpdateInput {
  coolerId?: string | null;
  coolerCode?: string | null;
  inventoryRecordId?: string;
  packed?: boolean;
  take?: number;
  packedQuantity?: number;
  quantity?: number;
  saveOnly?: boolean;
  picks?: { inventoryRecordId: string; quantity: number }[];
}

export interface SaveOrderPackingPayload {
  coolerId?: string | null;
  coolerCode?: string | null;
  packingNotes?: string | null;
  notes?: string | null;
  packerId?: string | null;
  items?: (PackItemUpdateInput & { productId?: string; itemId?: string; itemCode?: string })[];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class OrderFulfillmentService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly inventoryRepository: IInventoryRepository,
    private readonly coolerRepository: ICoolerRepository,
    private readonly cacheService?: ICacheService,
    private readonly availabilityService?: ProductAvailabilityService,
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

  /**
   * Resolves a cooler by UUID (`id`) or human-readable `coolerCode`, auto-creating if a new
   * coolerCode is supplied for an order with a customer, checks conflicts, and marks it `IN_USE`.
   */
  private async resolveAndReserveCooler(
    coolerRef: string | null,
    order: OrderWithDetails,
  ): Promise<string | null> {
    const trimmed = typeof coolerRef === 'string' ? coolerRef.trim() : '';
    if (!trimmed) return null;

    let cooler = UUID_REGEX.test(trimmed)
      ? await this.coolerRepository.findById(trimmed)
      : await this.coolerRepository.findByCode(trimmed);

    if (!cooler && UUID_REGEX.test(trimmed)) {
      throw new NotFoundError(`Cooler with ID ${trimmed} not found`);
    }

    if (!cooler) {
      const ownerId =
        order.customer?.id ||
        order.users?.find((u) => u.role === 'customer')?.id ||
        order.users?.[0]?.id;
      if (!ownerId) {
        throw new NotFoundError(`Cooler with code '${trimmed}' not found`);
      }
      cooler = await this.coolerRepository.create(ownerId, trimmed);
    }

    const activeOrder = await this.orderRepository.findActiveOrderByCoolerId(cooler.id, order.id);
    if (activeOrder) {
      throw new BadRequestError(
        `Cooler '${cooler.coolerCode}' is currently in use by order '${activeOrder.orderCode || activeOrder.id}'`,
      );
    }

    if (cooler.status !== 'IN_USE') {
      await this.coolerRepository.updateStatus(cooler.id, 'IN_USE');
    }

    return cooler.id;
  }

  private findOrderItemByRef(
    order: OrderWithDetails,
    ref: { productId?: string; itemId?: string; itemCode?: string },
  ): OrderWithDetails['items'][number] | undefined {
    const cleanCode = ref.itemCode?.trim().toLowerCase();
    return order.items.find(
      (i) =>
        (ref.productId && i.productId === ref.productId) ||
        (ref.itemId && (i.itemId === ref.itemId || i.productId === ref.itemId)) ||
        (cleanCode && i.itemCode?.trim().toLowerCase() === cleanCode),
    );
  }

  private async releaseCoolerIfUnused(
    oldCoolerId: string | null | undefined,
    excludeOrderId: string,
  ): Promise<void> {
    if (!oldCoolerId) return;
    const stillUsed = await this.orderRepository.findActiveOrderByCoolerId(
      oldCoolerId,
      excludeOrderId,
    );
    if (!stillUsed) {
      try {
        await this.coolerRepository.updateStatus(oldCoolerId, 'PICKED_UP');
      } catch (err) {
        logger.warn(`Failed to release cooler ${oldCoolerId}: ${(err as Error).message}`);
      }
    }
  }

  private async applyGlobalCoolerInTx(
    tx: Transaction,
    order: OrderWithDetails,
    coolerRef: string | null,
  ): Promise<string | null> {
    const resolvedCoolerId = await this.resolveAndReserveCooler(coolerRef, order);

    await this.orderRepository.update(
      order.id,
      { coolerId: resolvedCoolerId },
      undefined,
      undefined,
      tx,
    );
    if (this.orderRepository.updateOrderItemsCooler) {
      await this.orderRepository.updateOrderItemsCooler(order.id, resolvedCoolerId, tx);
    } else {
      for (const item of order.items) {
        await this.orderRepository.updateOrderItem(
          order.id,
          item.productId,
          { coolerId: resolvedCoolerId },
          tx,
        );
      }
    }

    if (order.coolerId && order.coolerId !== resolvedCoolerId) {
      await this.releaseCoolerIfUnused(order.coolerId, order.id);
    }

    return resolvedCoolerId;
  }

  async assignCooler(
    orderId: string,
    payload:
      | {
          coolerId?: string | null;
          coolerCode?: string | null;
          packingNotes?: string | null;
          notes?: string | null;
        }
      | { coolerId?: string; coolerCode?: string; productIds: string[] }[],
  ): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    if (!Array.isArray(payload)) {
      const resolvedNotes =
        payload.packingNotes !== undefined ? payload.packingNotes : payload.notes;
      const hasCoolerInput = payload.coolerCode !== undefined || payload.coolerId !== undefined;
      const rawCoolerRef =
        payload.coolerCode !== undefined ? payload.coolerCode : (payload.coolerId ?? null);

      await db.transaction(async (tx) => {
        if (hasCoolerInput) {
          await this.applyGlobalCoolerInTx(tx, order, rawCoolerRef);
        }
        if (resolvedNotes !== undefined) {
          await this.orderRepository.update(
            orderId,
            { packingNotes: resolvedNotes },
            undefined,
            undefined,
            tx,
          );
        }
      });

      const updated = await this.orderRepository.findById(orderId);
      await this.invalidateOrderCache(orderId);
      return updated!;
    }

    const coolers = payload;
    const resolvedIds: string[] = [];
    for (const assignment of coolers) {
      const ref = assignment.coolerCode ?? assignment.coolerId ?? null;
      const id = await this.resolveAndReserveCooler(ref, order);
      if (id) resolvedIds.push(id);
    }

    for (let idx = 0; idx < coolers.length; idx++) {
      const assignment = coolers[idx];
      const assignedId = resolvedIds[idx] ?? null;
      for (const productId of assignment.productIds) {
        await this.orderRepository.updateOrderItem(orderId, productId, {
          coolerId: assignedId,
        });
      }
    }

    if (!order.coolerId && resolvedIds.length > 0) {
      await this.orderRepository.update(orderId, {
        coolerId: resolvedIds[0],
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

  /** Validates and deducts stock from one explicit inventory record inside a transaction. */
  private async pickInventoryRecord(
    tx: Transaction,
    inventoryRecordId: string,
    quantity: number,
  ): Promise<{ inventoryRecordId: string; location: string; quantity: number }> {
    const invRecord = await this.inventoryRepository.findById(inventoryRecordId, tx);
    if (!invRecord) {
      throw new NotFoundError(`Inventory record ${inventoryRecordId} not found`);
    }

    if (invRecord.status !== 'in_stock' || invRecord.quantity <= 0) {
      throw new BadRequestError(
        `Inventory at '${invRecord.location || 'unknown'}' is not currently in stock`,
      );
    }

    if (invRecord.quantity < quantity) {
      throw new BadRequestError(
        `Insufficient stock at '${invRecord.location || 'unknown'}'. Available: ${invRecord.quantity}, requested: ${quantity}`,
      );
    }

    const remainingQty = invRecord.quantity - quantity;
    await this.inventoryRepository.update(
      invRecord.id,
      {
        quantity: remainingQty,
        status: remainingQty === 0 ? 'picked' : 'in_stock',
      },
      tx,
    );

    return {
      inventoryRecordId: invRecord.id,
      location: invRecord.location || 'Unknown',
      quantity,
    };
  }

  /** Automatically allocates a take quantity FIFO across in-stock rows for the item. */
  private async pickFifoInventory(
    tx: Transaction,
    item: OrderWithDetails['items'][number],
    requestedQty: number,
  ): Promise<{ inventoryRecordId: string; location: string; quantity: number }[]> {
    if (!item.itemId) {
      throw new BadRequestError(`Item inventory reference missing for '${item.name}'`);
    }

    const rows = await this.inventoryRepository.findInStockByItemIdForUpdate(item.itemId, tx);
    const totalAvailable = rows.reduce((sum, r) => sum + r.quantity, 0);
    if (requestedQty > totalAvailable) {
      throw new BadRequestError(
        `Insufficient stock for '${item.name}'. Available: ${totalAvailable}, requested: ${requestedQty}`,
      );
    }

    let remainingToPick = requestedQty;
    const picks: { inventoryRecordId: string; location: string; quantity: number }[] = [];

    for (const row of rows) {
      if (remainingToPick <= 0) break;
      const takeFromRow = Math.min(remainingToPick, row.quantity);
      const nextQty = row.quantity - takeFromRow;

      await this.inventoryRepository.update(
        row.id,
        {
          quantity: nextQty,
          status: nextQty === 0 ? 'picked' : 'in_stock',
        },
        tx,
      );

      picks.push({
        inventoryRecordId: row.id,
        location: row.location || 'Warehouse',
        quantity: takeFromRow,
      });
      remainingToPick -= takeFromRow;
    }

    return picks;
  }

  /** Applies an item pack/take update idempotently inside an active transaction. */
  private async applyItemPackingUpdate(
    tx: Transaction,
    orderId: string,
    item: OrderWithDetails['items'][number],
    input: PackItemUpdateInput,
    options: { defaultPackedOnTake: boolean; overrideCoolerId?: string | null },
  ): Promise<{ packed: boolean; packedQuantity: number }> {
    const rawTake = input.take ?? input.packedQuantity ?? input.quantity;
    if (rawTake !== undefined) {
      if (rawTake < 0) {
        throw new BadRequestError(`Take quantity for '${item.name}' cannot be negative`);
      }
      if (rawTake > item.quantity) {
        throw new BadRequestError(
          `Take quantity (${rawTake}) for '${item.name}' cannot exceed ordered quantity (${item.quantity})`,
        );
      }
    }

    let requestedPicks: { inventoryRecordId: string; quantity: number }[] = [];
    if (input.picks && input.picks.length > 0) {
      requestedPicks = input.picks;
    } else if (input.inventoryRecordId) {
      const qtyForRecord = rawTake ?? item.quantity;
      if (qtyForRecord > 0) {
        requestedPicks = [{ inventoryRecordId: input.inventoryRecordId, quantity: qtyForRecord }];
      }
    }

    if (requestedPicks.length > 0) {
      const totalPickedQty = requestedPicks.reduce((sum, p) => sum + p.quantity, 0);
      if (totalPickedQty > item.quantity) {
        throw new BadRequestError(
          `Total picked quantity (${totalPickedQty}) cannot exceed the ordered quantity (${item.quantity})`,
        );
      }
    }

    const existingPackedQty = resolveItemPackedQuantity(item);
    const sameTakeWithoutExplicitPicks =
      rawTake !== undefined &&
      requestedPicks.length === 0 &&
      rawTake === existingPackedQty &&
      (rawTake === 0 || (Array.isArray(item.picks) && item.picks.length > 0));

    let nextPicks = item.picks || null;
    let nextInventoryRecordId = item.inventoryRecordId ?? null;
    let nextPackedQty = existingPackedQty;

    const shouldAdjustStock =
      !sameTakeWithoutExplicitPicks &&
      (requestedPicks.length > 0 || rawTake !== undefined || input.packed === false);

    if (shouldAdjustStock) {
      await restoreOrderItemPicks(tx, item);

      if (requestedPicks.length > 0) {
        const pickedRows: { inventoryRecordId: string; location: string; quantity: number }[] = [];
        for (const pick of requestedPicks) {
          pickedRows.push(
            await this.pickInventoryRecord(tx, pick.inventoryRecordId, pick.quantity),
          );
        }
        nextPicks = pickedRows;
        nextInventoryRecordId = pickedRows[0]?.inventoryRecordId || null;
        nextPackedQty = pickedRows.reduce((sum, p) => sum + p.quantity, 0);
      } else if (rawTake !== undefined) {
        if (rawTake === 0) {
          nextPicks = null;
          nextInventoryRecordId = null;
          nextPackedQty = 0;
        } else {
          const pickedRows = await this.pickFifoInventory(tx, item, rawTake);
          nextPicks = pickedRows;
          nextInventoryRecordId = pickedRows[0]?.inventoryRecordId || null;
          nextPackedQty = rawTake;
        }
      } else {
        // Explicit unpack (input.packed === false without quantities)
        nextPicks = null;
        nextInventoryRecordId = null;
        nextPackedQty = 0;
      }
    } else if (
      input.packed === true &&
      rawTake === undefined &&
      requestedPicks.length === 0 &&
      existingPackedQty === 0
    ) {
      nextPackedQty = item.quantity;
    }

    let nextPacked: boolean;
    if (rawTake === 0 || input.packed === false) {
      nextPacked = false;
    } else if (input.packed !== undefined) {
      nextPacked = input.packed;
    } else if (options.defaultPackedOnTake) {
      nextPacked = rawTake !== undefined ? rawTake > 0 : true;
    } else {
      nextPacked = Boolean(item.packed);
    }

    const nextCoolerId =
      options.overrideCoolerId !== undefined
        ? options.overrideCoolerId
        : input.coolerId !== undefined
          ? input.coolerId
          : item.coolerId;

    const updatedItem = await this.orderRepository.updateOrderItem(
      orderId,
      item.productId,
      {
        coolerId: nextCoolerId,
        inventoryRecordId: nextInventoryRecordId,
        packed: nextPacked,
        packedQuantity: nextPackedQty,
        picks: nextPicks,
      },
      tx,
    );
    if (!updatedItem) throw new BadRequestError('Failed to update order item');

    return { packed: nextPacked, packedQuantity: nextPackedQty };
  }

  async packOrderItem(
    orderId: string,
    productIdOrCode: string,
    updateData: PackItemUpdateInput,
  ): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const item = this.findOrderItemByRef(order, {
      productId: productIdOrCode,
      itemId: productIdOrCode,
      itemCode: productIdOrCode,
    });
    if (!item) throw new NotFoundError(`Item ${productIdOrCode} not found in Order ${orderId}`);

    const hasCoolerInput = updateData.coolerCode !== undefined || updateData.coolerId !== undefined;
    const rawCoolerRef =
      updateData.coolerCode !== undefined ? updateData.coolerCode : (updateData.coolerId ?? null);

    await db.transaction(async (tx) => {
      let resolvedCoolerId: string | null | undefined;
      if (hasCoolerInput) {
        resolvedCoolerId = await this.applyGlobalCoolerInTx(tx, order, rawCoolerRef);
      }

      const outcome = await this.applyItemPackingUpdate(tx, orderId, item, updateData, {
        defaultPackedOnTake: true,
        overrideCoolerId: hasCoolerInput ? resolvedCoolerId : undefined,
      });

      const allItemsFullyPacked =
        !updateData.saveOnly &&
        order.items.every((i) => {
          if (i.productId === item.productId) {
            return outcome.packed && outcome.packedQuantity >= i.quantity;
          }
          return Boolean(i.packed) && resolveItemPackedQuantity(i) >= i.quantity;
        });

      const anyItemProgress = order.items.some((i) =>
        i.productId === item.productId
          ? outcome.packed || outcome.packedQuantity > 0
          : Boolean(i.packed) || resolveItemPackedQuantity(i) > 0,
      );

      const now = new Date();
      if (allItemsFullyPacked) {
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
      } else if (anyItemProgress) {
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
              coolerReadyAt: null,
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
    if (this.availabilityService && item.itemId) {
      await this.availabilityService.syncItemStockAvailability([item.itemId]);
    }
    return updatedOrder!;
  }

  /**
   * Saves partial or updated cooler packing progress (global coolerId, optional packingNotes,
   * and per-item take quantities) without marking the order cooler_ready / completed.
   */
  async savePackingProgress(
    orderId: string,
    payload: SaveOrderPackingPayload,
  ): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const blockedStatuses = [
      'on_route',
      'delivered',
      'cooler_pickup',
      'return',
      'cancelled',
      'archived',
    ];
    if (blockedStatuses.includes(order.status)) {
      throw new BadRequestError(
        `Cannot save packing progress when order status is '${order.status}'`,
      );
    }

    const affectedItemIds = new Set<string>();
    const resolvedNotes = payload.packingNotes !== undefined ? payload.packingNotes : payload.notes;
    const hasCoolerInput = payload.coolerCode !== undefined || payload.coolerId !== undefined;
    const rawCoolerRef =
      payload.coolerCode !== undefined ? payload.coolerCode : (payload.coolerId ?? null);

    await db.transaction(async (tx) => {
      let effectiveCoolerId: string | null = order.coolerId ?? null;

      if (hasCoolerInput) {
        effectiveCoolerId = await this.applyGlobalCoolerInTx(tx, order, rawCoolerRef);
      }

      for (const entry of payload.items || []) {
        const orderItem = this.findOrderItemByRef(order, entry);
        if (!orderItem) {
          throw new NotFoundError(
            `Item ${entry.productId || entry.itemCode || entry.itemId || ''} not found in Order ${orderId}`,
          );
        }

        await this.applyItemPackingUpdate(tx, orderId, orderItem, entry, {
          defaultPackedOnTake: false,
          overrideCoolerId: effectiveCoolerId,
        });

        if (orderItem.itemId) {
          affectedItemIds.add(orderItem.itemId);
        }
      }

      const now = new Date();
      const orderPatch: Parameters<IOrderRepository['update']>[1] = {};
      if (resolvedNotes !== undefined) {
        orderPatch.packingNotes = resolvedNotes;
      }
      if (payload.packerId !== undefined && !order.packingStartedAt) {
        orderPatch.packerId = payload.packerId;
      }

      // Save & Close transitions Start Packing ('requested') -> 'packing' and never marks cooler_ready.
      if (order.status === 'requested' || order.status === 'cooler_ready') {
        orderPatch.status = 'packing';
        orderPatch.packingStartedAt = order.packingStartedAt || now;
        if (order.status === 'cooler_ready') {
          orderPatch.coolerReadyAt = null;
        }
      }

      if (Object.keys(orderPatch).length > 0) {
        await this.orderRepository.update(orderId, orderPatch, undefined, undefined, tx);
      }
    });

    const updatedOrder = await this.orderRepository.findById(orderId);
    await this.invalidateOrderCache(orderId);
    if (this.availabilityService && affectedItemIds.size > 0) {
      await this.availabilityService.syncItemStockAvailability(Array.from(affectedItemIds));
    }
    return updatedOrder!;
  }

  async unpackOrderItem(orderId: string, productIdOrCode: string): Promise<OrderWithDetails> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundError(`Order with ID ${orderId} not found`);

    const item = this.findOrderItemByRef(order, {
      productId: productIdOrCode,
      itemId: productIdOrCode,
      itemCode: productIdOrCode,
    });
    if (!item) throw new NotFoundError(`Item ${productIdOrCode} not found in Order ${orderId}`);

    await db.transaction(async (tx) => {
      await restoreOrderItemPicks(tx, item, { recreateMissingFromItemId: item.itemId });

      const updatedItem = await this.orderRepository.updateOrderItem(
        orderId,
        item.productId,
        {
          coolerId: order.coolerId || null,
          inventoryRecordId: null,
          packed: false,
          packedQuantity: 0,
          picks: null,
        },
        tx,
      );
      if (!updatedItem) throw new BadRequestError('Failed to unpack order item');

      // If the order was cooler_ready, revert status to packing since an item was unpacked
      if (order.status === 'cooler_ready') {
        await this.orderRepository.update(
          orderId,
          {
            status: 'packing',
            coolerReadyAt: null,
          },
          undefined,
          undefined,
          tx,
        );
      }
    });

    const updatedOrder = await this.orderRepository.findById(orderId);
    await this.invalidateOrderCache(orderId);
    if (this.availabilityService && item.itemId) {
      await this.availabilityService.syncItemStockAvailability([item.itemId]);
    }
    return updatedOrder!;
  }
}
