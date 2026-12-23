import { IInventoryRepository } from '../interfaces/repositories/inventory.repository.interface';
import {
  CreateInventoryInput,
  UpdateInventoryInput,
  AdjustInventoryInput,
  AdjustItemInventoryInput,
  GetInventoryQueryInput,
  StoreInventoryInput,
  SplitInventoryInput,
} from '../dtos/inventory.dto';
import { Inventory, NewInventory, orderItems, products, items, inventory } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { db, Transaction } from '../db/connection';
import { eq, and, or, isNull, gt, asc } from 'drizzle-orm';
import { logger } from '../shared/logger';
import { ProductAvailabilityService } from './product_availability.service';

export class InventoryService {
  constructor(
    private readonly inventoryRepository: IInventoryRepository,
    private readonly availabilityService?: ProductAvailabilityService,
  ) {}

  async getInventory(filters: GetInventoryQueryInput): Promise<Record<string, unknown>[]> {
    const rawInventory = await this.inventoryRepository.findAll(filters);

    // Grouping by Category -> Subcategory -> Item Name
    const categoryMap = new Map<
      string,
      {
        position: number;
        subcategoriesMap: Map<string, { position: number; itemMap: Map<string, unknown[]> }>;
      }
    >();

    for (const record of rawInventory) {
      const categoryName = (record.category as string) || 'Uncategorized';
      const categoryPosition = (record.categoryPosition as number) ?? 999999;
      const subcategoryName = (record.subcategory as string) || 'General';
      const subcategoryPosition = (record.subcategoryPosition as number) ?? 999999;
      const itemName = (record.itemName as string) || 'Unknown Item';

      if (!categoryMap.has(categoryName)) {
        categoryMap.set(categoryName, {
          position: categoryPosition,
          subcategoriesMap: new Map(),
        });
      }
      const catEntry = categoryMap.get(categoryName)!;
      catEntry.position = Math.min(catEntry.position, categoryPosition);

      if (!catEntry.subcategoriesMap.has(subcategoryName)) {
        catEntry.subcategoriesMap.set(subcategoryName, {
          position: subcategoryPosition,
          itemMap: new Map(),
        });
      }
      const subEntry = catEntry.subcategoriesMap.get(subcategoryName)!;
      subEntry.position = Math.min(subEntry.position, subcategoryPosition);

      if (!subEntry.itemMap.has(itemName)) {
        subEntry.itemMap.set(itemName, []);
      }
      subEntry.itemMap.get(itemName)!.push(record);
    }

    // Convert Map structure to Arrays for JSON response, sorted by category and subcategory position
    const groupedInventory = Array.from(categoryMap.entries())
      .sort((a, b) => a[1].position - b[1].position)
      .map(([category, catData]) => ({
        category,
        subcategories: Array.from(catData.subcategoriesMap.entries())
          .sort((a, b) => a[1].position - b[1].position)
          .map(([subcategory, subData]) => ({
            subcategory,
            items: Array.from(subData.itemMap.entries()).map(([itemName, records]) => ({
              itemName,
              records,
            })),
          })),
      }));

    return groupedInventory;
  }

  async getInventoryById(id: string): Promise<Inventory> {
    const inventory = await this.inventoryRepository.findById(id);
    if (!inventory) {
      throw new NotFoundError(`Inventory with ID ${id} not found`);
    }
    return inventory;
  }

  private async resolveItemId(
    input: { itemId?: string; productId?: string },
    tx?: Transaction,
  ): Promise<string> {
    const exec = tx || db;
    let resolvedItemId = input.itemId;

    if (!resolvedItemId && input.productId) {
      const [prod] = await exec
        .select({ itemId: products.itemId })
        .from(products)
        .where(eq(products.id, input.productId))
        .limit(1);
      if (!prod) {
        throw new NotFoundError(`Product with ID ${input.productId} not found`);
      }
      resolvedItemId = prod.itemId;
    }

    if (!resolvedItemId) {
      throw new BadRequestError('Either itemId or productId must be provided');
    }

    const [foundItem] = await exec
      .select({ id: items.id })
      .from(items)
      .where(eq(items.id, resolvedItemId))
      .limit(1);

    if (!foundItem) {
      throw new NotFoundError(`Item with ID ${resolvedItemId} not found`);
    }

    return foundItem.id;
  }

  private resolveSignedDelta(input: {
    delta?: number;
    operation?: 'add' | 'subtract';
    quantity?: number;
  }): number {
    if (input.delta !== undefined) {
      if (input.delta === 0) {
        throw new BadRequestError('Adjustment delta must be non-zero');
      }
      return input.delta;
    }
    if (input.operation && input.quantity !== undefined) {
      return input.operation === 'subtract' ? -Math.abs(input.quantity) : Math.abs(input.quantity);
    }
    throw new BadRequestError('Provide either delta or both operation and quantity');
  }

  async createInventory(input: CreateInventoryInput): Promise<Inventory> {
    const itemId = await this.resolveItemId({ itemId: input.itemId, productId: input.productId });
    const data: NewInventory = {
      itemId,
      distributorOrderId: input.distributorOrderId ?? null,
      quantity: input.quantity,
      location: input.location ?? 'Warehouse',
      expirationDate: input.expirationDate ? new Date(input.expirationDate) : null,
      status: input.status || 'in_stock',
    };
    const created = await this.inventoryRepository.create(data);
    if (this.availabilityService) {
      await this.availabilityService.syncItemStockAvailability([itemId]);
    }
    return created;
  }

  async updateInventory(
    id: string,
    input: UpdateInventoryInput,
    actorId?: string,
  ): Promise<Inventory> {
    if (input.delta !== undefined) {
      const result = await this.adjustInventory(
        id,
        {
          delta: input.delta,
          location: input.location,
          expirationDate: input.expirationDate,
          status: input.status,
          reason: input.reason,
        },
        actorId,
      );
      return result.inventory;
    }

    const updated = await db.transaction(async (tx) => {
      const existing = await this.inventoryRepository.findByIdForUpdate(id, tx);
      if (!existing) {
        throw new NotFoundError(`Inventory with ID ${id} not found`);
      }

      const data: Partial<Inventory> = {};
      if (input.itemId !== undefined) {
        await this.resolveItemId({ itemId: input.itemId }, tx);
        data.itemId = input.itemId;
      }
      if (input.distributorOrderId !== undefined) {
        data.distributorOrderId = input.distributorOrderId;
      }
      if (input.quantity !== undefined) {
        if (input.quantity < 0) {
          throw new BadRequestError('Inventory quantity cannot be negative');
        }
        data.quantity = input.quantity;
      }
      if (input.location !== undefined) {
        data.location = input.location;
      }
      if (input.expirationDate !== undefined) {
        data.expirationDate = input.expirationDate ? new Date(input.expirationDate) : null;
      }
      if (input.status !== undefined) {
        data.status = input.status;
      }

      const row = await this.inventoryRepository.update(id, data, tx);
      if (!row) {
        throw new NotFoundError(`Inventory with ID ${id} not found`);
      }

      if (input.quantity !== undefined && input.quantity !== existing.quantity) {
        logger.info(
          `Manual inventory quantity set: id=${id}, itemId=${existing.itemId}, prev=${existing.quantity}, next=${row.quantity}, status=${row.status}, reason=${input.reason || 'manual_update'}, by=${actorId || 'unknown'}`,
        );
      }

      return row;
    });

    if (this.availabilityService) {
      await this.availabilityService.syncItemStockAvailability([updated.itemId]);
    }
    return updated;
  }

  async adjustInventory(
    id: string,
    input: AdjustInventoryInput,
    actorId?: string,
  ): Promise<{
    inventory: Inventory;
    previousQuantity: number;
    delta: number;
    newQuantity: number;
    reason: string | null;
  }> {
    const signedDelta = this.resolveSignedDelta(input);

    const result = await db.transaction(async (tx) => {
      const existing = await this.inventoryRepository.findByIdForUpdate(id, tx);
      if (!existing) {
        throw new NotFoundError(`Inventory with ID ${id} not found`);
      }

      const newQuantity = existing.quantity + signedDelta;
      if (newQuantity < 0) {
        throw new BadRequestError(
          `Cannot subtract ${Math.abs(signedDelta)} units; only ${existing.quantity} available in this inventory record`,
        );
      }

      let nextStatus = existing.status;
      if (input.status !== undefined) {
        nextStatus = input.status;
      } else if (signedDelta > 0 && newQuantity > 0 && existing.status === 'picked') {
        nextStatus = 'in_stock';
      }

      const updatePayload: Partial<Inventory> = {
        quantity: newQuantity,
        status: nextStatus,
      };
      if (input.location !== undefined) {
        updatePayload.location = input.location;
      }
      if (input.expirationDate !== undefined) {
        updatePayload.expirationDate = input.expirationDate ? new Date(input.expirationDate) : null;
      }

      const updated = await this.inventoryRepository.update(id, updatePayload, tx);
      if (!updated) {
        throw new NotFoundError(`Inventory with ID ${id} not found`);
      }

      logger.info(
        `Manual inventory adjustment: id=${id}, itemId=${existing.itemId}, prev=${existing.quantity}, delta=${signedDelta}, next=${newQuantity}, status=${nextStatus}, reason=${input.reason || 'manual_adjustment'}, by=${actorId || 'unknown'}`,
      );

      return {
        inventory: updated,
        previousQuantity: existing.quantity,
        delta: signedDelta,
        newQuantity,
        reason: input.reason || null,
      };
    });

    if (this.availabilityService) {
      await this.availabilityService.syncItemStockAvailability([result.inventory.itemId]);
    }
    return result;
  }

  async adjustInventoryByItem(
    input: AdjustItemInventoryInput,
    actorId?: string,
  ): Promise<{
    itemId: string;
    delta: number;
    records: Inventory[];
    reason: string | null;
  }> {
    const signedDelta = this.resolveSignedDelta(input);

    const result = await db.transaction(async (tx) => {
      const itemId = await this.resolveItemId(
        { itemId: input.itemId, productId: input.productId },
        tx,
      );

      if (signedDelta > 0) {
        const targetLocation = input.location?.trim() || 'Warehouse';
        const targetExp = input.expirationDate ? new Date(input.expirationDate) : null;

        // Find matching in_stock lot at this location (and matching expiration if specified)
        const existingLots = await tx
          .select()
          .from(inventory)
          .where(
            and(
              eq(inventory.itemId, itemId),
              eq(inventory.location, targetLocation),
              eq(inventory.status, 'in_stock'),
            ),
          )
          .orderBy(asc(inventory.createdAt))
          .for('update');

        const matchingLot = existingLots.find((lot) => {
          if (targetExp) {
            return (
              lot.expirationDate &&
              lot.expirationDate.toISOString().split('T')[0] ===
                targetExp.toISOString().split('T')[0]
            );
          }
          return true;
        });

        let resultRecord: Inventory;
        if (matchingLot) {
          const updated = await this.inventoryRepository.update(
            matchingLot.id,
            {
              quantity: matchingLot.quantity + signedDelta,
              status: input.status || 'in_stock',
              ...(targetExp ? { expirationDate: targetExp } : {}),
            },
            tx,
          );
          resultRecord = updated!;
        } else {
          resultRecord = await this.inventoryRepository.create(
            {
              itemId,
              quantity: signedDelta,
              location: targetLocation,
              expirationDate: targetExp,
              status: input.status || 'in_stock',
            },
            tx,
          );
        }

        logger.info(
          `Manual item inventory add: itemId=${itemId}, location=${targetLocation}, delta=+${signedDelta}, recordId=${resultRecord.id}, newQty=${resultRecord.quantity}, reason=${input.reason || 'manual_add'}, by=${actorId || 'unknown'}`,
        );

        return {
          itemId,
          delta: signedDelta,
          records: [resultRecord],
          reason: input.reason || null,
        };
      }

      // Subtracting stock across matching in_stock records (FEFO: earliest expiration first)
      const toSubtract = Math.abs(signedDelta);
      const conditions = [
        eq(inventory.itemId, itemId),
        eq(inventory.status, 'in_stock'),
        gt(inventory.quantity, 0),
      ];
      if (input.location && input.location.trim()) {
        conditions.push(eq(inventory.location, input.location.trim()));
      }

      const candidateLots = await tx
        .select()
        .from(inventory)
        .where(and(...conditions))
        .orderBy(asc(inventory.expirationDate), asc(inventory.createdAt))
        .for('update');

      const totalAvailable = candidateLots.reduce((sum, lot) => sum + lot.quantity, 0);
      if (totalAvailable < toSubtract) {
        const locLabel = input.location ? ` at '${input.location}'` : '';
        throw new BadRequestError(
          `Insufficient in-stock inventory${locLabel} for item ${itemId}. Available: ${totalAvailable}, requested subtraction: ${toSubtract}`,
        );
      }

      let remaining = toSubtract;
      const updatedRecords: Inventory[] = [];

      for (const lot of candidateLots) {
        if (remaining <= 0) break;
        const deduct = Math.min(lot.quantity, remaining);
        const nextQty = lot.quantity - deduct;
        const nextStatus = nextQty === 0 && input.status ? input.status : lot.status;

        const updated = await this.inventoryRepository.update(
          lot.id,
          { quantity: nextQty, status: nextStatus },
          tx,
        );
        if (updated) {
          updatedRecords.push(updated);
        }
        remaining -= deduct;
      }

      logger.info(
        `Manual item inventory subtract: itemId=${itemId}, location=${input.location || 'any'}, delta=${signedDelta}, affectedRecords=${updatedRecords.length}, reason=${input.reason || 'manual_subtract'}, by=${actorId || 'unknown'}`,
      );

      return {
        itemId,
        delta: signedDelta,
        records: updatedRecords,
        reason: input.reason || null,
      };
    });

    if (this.availabilityService) {
      await this.availabilityService.syncItemStockAvailability([result.itemId]);
    }
    return result;
  }

  async deleteInventory(id: string): Promise<void> {
    const inv = await this.inventoryRepository.findById(id);
    if (!inv) {
      throw new NotFoundError(`Inventory with ID ${id} not found`);
    }
    await this.inventoryRepository.delete(id);
    if (this.availabilityService) {
      await this.availabilityService.syncItemStockAvailability([inv.itemId]);
    }
  }

  async storeInventory(input: StoreInventoryInput): Promise<Inventory[]> {
    const inserted = await db.transaction(async (tx) => {
      // 1. Fetch order items for this order with their products
      const orderItemsList = await tx
        .select({
          itemId: products.itemId,
          productId: products.id,
          quantity: orderItems.quantity,
          status: orderItems.status,
          expirationDate: orderItems.expirationDate,
        })
        .from(orderItems)
        .innerJoin(products, eq(orderItems.productId, products.id))
        .where(
          and(
            eq(orderItems.orderId, input.distributorOrderId),
            or(eq(orderItems.status, 'accepted'), isNull(orderItems.status)),
          ),
        );

      if (orderItemsList.length === 0) {
        throw new BadRequestError(
          `No accepted items found to store for order ${input.distributorOrderId}`,
        );
      }

      // Map product IDs to item IDs, and track valid accepted item IDs
      const productToItemMap = new Map<string, string>();
      const acceptedItemIds = new Set<string>();
      const defaultExpPerItem = new Map<string, Date | null>();

      for (const oi of orderItemsList) {
        if (oi.itemId) {
          productToItemMap.set(oi.productId, oi.itemId);
          acceptedItemIds.add(oi.itemId);
          if (oi.expirationDate && !defaultExpPerItem.has(oi.itemId)) {
            defaultExpPerItem.set(oi.itemId, oi.expirationDate);
          }
        }
      }

      // 2. Resolve item ID for each input entry
      const resolvedItems: Array<{
        itemId: string;
        quantity: number;
        location: string;
        expirationDate?: Date;
      }> = [];

      for (const i of input.items) {
        let realItemId = i.itemId;
        if (!realItemId && i.productId) {
          realItemId = productToItemMap.get(i.productId);
        } else if (realItemId && productToItemMap.has(realItemId)) {
          realItemId = productToItemMap.get(realItemId)!;
        }

        if (!realItemId && i.productId) {
          const [prod] = await tx
            .select({ itemId: products.itemId })
            .from(products)
            .where(eq(products.id, i.productId));
          if (prod && prod.itemId) {
            realItemId = prod.itemId;
          }
        }

        if (!realItemId || !acceptedItemIds.has(realItemId)) {
          throw new BadRequestError(
            `Item ${i.itemId || i.productId} is not an accepted item for order ${input.distributorOrderId}`,
          );
        }

        const expDate = i.expirationDate
          ? new Date(i.expirationDate)
          : defaultExpPerItem.get(realItemId) || undefined;

        resolvedItems.push({
          itemId: realItemId,
          quantity: i.quantity,
          location: i.location,
          expirationDate: expDate,
        });
      }

      // 3. Group incoming allocations by item ID
      const incomingByItem = new Map<string, typeof resolvedItems>();
      for (const item of resolvedItems) {
        if (!incomingByItem.has(item.itemId)) {
          incomingByItem.set(item.itemId, []);
        }
        incomingByItem.get(item.itemId)!.push(item);
      }

      // 4. Save unpacked inventory records without artificial case maximums
      const itemsToInsert: NewInventory[] = [];

      for (const [itemId, incomingList] of incomingByItem.entries()) {
        // Re-submission or fresh allocation: replace prior inventory records for this item in this order
        await tx
          .delete(inventory)
          .where(
            and(
              eq(inventory.distributorOrderId, input.distributorOrderId),
              eq(inventory.itemId, itemId),
            ),
          );

        for (const item of incomingList) {
          itemsToInsert.push({
            distributorOrderId: input.distributorOrderId,
            itemId: item.itemId,
            quantity: item.quantity,
            location: item.location,
            status: 'in_stock',
            expirationDate: item.expirationDate,
          });
        }
      }

      if (itemsToInsert.length === 0) {
        return [];
      }

      return await tx.insert(inventory).values(itemsToInsert).returning();
    });

    if (this.availabilityService && inserted.length > 0) {
      await this.availabilityService.syncItemStockAvailability(inserted.map((i) => i.itemId));
    }
    return inserted;
  }

  async splitInventory(id: string, input: SplitInventoryInput): Promise<Inventory[]> {
    const existing = await this.inventoryRepository.findById(id);
    if (!existing) {
      throw new NotFoundError('Inventory record not found');
    }

    const totalSplitQuantity = input.splits.reduce((sum, split) => sum + split.quantity, 0);
    if (totalSplitQuantity !== existing.quantity) {
      throw new BadRequestError('The sum of split quantities must equal the original quantity');
    }

    const newRecords = input.splits.map((split) => ({
      ...existing,
      id: undefined, // Let the DB generate a new UUID
      quantity: split.quantity,
      location: split.location,
      createdAt: undefined,
      updatedAt: undefined,
    }));

    return this.inventoryRepository.replaceInventory(id, newRecords as NewInventory[]);
  }

  async getLocations(): Promise<string[]> {
    return this.inventoryRepository.getLocations();
  }
}
