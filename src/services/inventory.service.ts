import { IInventoryRepository } from '../interfaces/repositories/inventory.repository.interface';
import {
  CreateInventoryInput,
  UpdateInventoryInput,
  GetInventoryQueryInput,
  StoreInventoryInput,
  SplitInventoryInput,
} from '../dtos/inventory.dto';
import { Inventory, NewInventory, orderItems, products, inventory } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { eq, and, or, isNull } from 'drizzle-orm';

export class InventoryService {
  constructor(private readonly inventoryRepository: IInventoryRepository) {}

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

  async createInventory(input: CreateInventoryInput): Promise<Inventory> {
    const data = {
      ...input,
      expirationDate: input.expirationDate ? new Date(input.expirationDate) : undefined,
    };
    return this.inventoryRepository.create(data as NewInventory);
  }

  async updateInventory(id: string, input: UpdateInventoryInput): Promise<Inventory> {
    const data: Partial<Inventory> = {
      ...input,
      expirationDate: input.expirationDate ? new Date(input.expirationDate) : undefined,
    };
    const updated = await this.inventoryRepository.update(id, data);
    if (!updated) {
      throw new NotFoundError(`Inventory with ID ${id} not found`);
    }
    return updated;
  }

  async deleteInventory(id: string): Promise<void> {
    const inventory = await this.inventoryRepository.findById(id);
    if (!inventory) {
      throw new NotFoundError(`Inventory with ID ${id} not found`);
    }
    await this.inventoryRepository.delete(id);
  }

  async storeInventory(input: StoreInventoryInput): Promise<Inventory[]> {
    return await db.transaction(async (tx) => {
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

      // Map product IDs to item IDs, and calculate max allowed quantity per item
      const productToItemMap = new Map<string, string>();
      const maxAllowedPerItem = new Map<string, number>();
      const defaultExpPerItem = new Map<string, Date | null>();

      for (const oi of orderItemsList) {
        if (oi.itemId) {
          productToItemMap.set(oi.productId, oi.itemId);
          maxAllowedPerItem.set(oi.itemId, (maxAllowedPerItem.get(oi.itemId) || 0) + oi.quantity);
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

        if (!realItemId || !maxAllowedPerItem.has(realItemId)) {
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

      // 3. Fetch already stored inventory for this order
      const alreadyStored = await tx
        .select({
          id: inventory.id,
          itemId: inventory.itemId,
          quantity: inventory.quantity,
          location: inventory.location,
        })
        .from(inventory)
        .where(eq(inventory.distributorOrderId, input.distributorOrderId));

      const existingByItem = new Map<string, typeof alreadyStored>();
      for (const s of alreadyStored) {
        if (!existingByItem.has(s.itemId)) {
          existingByItem.set(s.itemId, []);
        }
        existingByItem.get(s.itemId)!.push(s);
      }

      const incomingByItem = new Map<string, typeof resolvedItems>();
      for (const item of resolvedItems) {
        if (!incomingByItem.has(item.itemId)) {
          incomingByItem.set(item.itemId, []);
        }
        incomingByItem.get(item.itemId)!.push(item);
      }

      // 4. Validate quantities and prepare records to insert
      const itemsToInsert: NewInventory[] = [];

      for (const [itemId, incomingList] of incomingByItem.entries()) {
        const maxAllowed = maxAllowedPerItem.get(itemId) || 0;
        const totalIncomingQty = incomingList.reduce((sum, item) => sum + item.quantity, 0);

        const existingList = existingByItem.get(itemId) || [];
        const totalExistingQty = existingList.reduce((sum, item) => sum + item.quantity, 0);

        if (totalIncomingQty > maxAllowed) {
          throw new BadRequestError(
            `Cannot store ${totalIncomingQty} of item ${itemId}. Maximum allowed for this order is ${maxAllowed}.`,
          );
        }

        if (totalIncomingQty + totalExistingQty <= maxAllowed) {
          // Incremental addition: add new allocations alongside existing ones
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
        } else {
          // Re-submission or replacement of full allocation:
          // Remove previous inventory records for this item in this order and insert fresh allocation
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
      }

      if (itemsToInsert.length === 0) {
        return [];
      }

      return await tx.insert(inventory).values(itemsToInsert).returning();
    });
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
