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
import { eq, and } from 'drizzle-orm';

export class InventoryService {
  constructor(private readonly inventoryRepository: IInventoryRepository) {}

  async getInventory(filters: GetInventoryQueryInput): Promise<Record<string, unknown>[]> {
    const rawInventory = await this.inventoryRepository.findAll(filters);

    // Grouping by Category -> Subcategory -> Item Name
    const categoryMap = new Map<string, Map<string, Map<string, unknown[]>>>();

    for (const record of rawInventory) {
      const categoryName = (record.category as string) || 'Uncategorized';
      const subcategoryName = (record.subcategory as string) || 'General';
      const itemName = (record.itemName as string) || 'Unknown Item';

      if (!categoryMap.has(categoryName)) {
        categoryMap.set(categoryName, new Map<string, Map<string, unknown[]>>());
      }
      const subcategoryMap = categoryMap.get(categoryName)!;

      if (!subcategoryMap.has(subcategoryName)) {
        subcategoryMap.set(subcategoryName, new Map<string, unknown[]>());
      }
      const itemMap = subcategoryMap.get(subcategoryName)!;

      if (!itemMap.has(itemName)) {
        itemMap.set(itemName, []);
      }
      itemMap.get(itemName)!.push(record);
    }

    // Convert Map structure to Arrays for JSON response
    const groupedInventory = Array.from(categoryMap.entries()).map(([category, subMap]) => ({
      category,
      subcategories: Array.from(subMap.entries()).map(([subcategory, itemMap]) => ({
        subcategory,
        items: Array.from(itemMap.entries()).map(([itemName, records]) => ({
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
      // 1. Fetch all accepted items for this order and group by itemId
      const acceptedOrderItems = await tx
        .select({
          itemId: products.itemId,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .innerJoin(products, eq(orderItems.productId, products.id))
        .where(
          and(
            eq(orderItems.orderId, input.distributorOrderId),
            eq(orderItems.status, 'accepted'),
          ),
        );

      const allowedQuantities = new Map<string, number>();
      for (const oi of acceptedOrderItems) {
        if (oi.itemId) {
          allowedQuantities.set(oi.itemId, (allowedQuantities.get(oi.itemId) || 0) + oi.quantity);
        }
      }

      // 2. Fetch already stored inventory for this order to prevent double-storing
      const alreadyStored = await tx
        .select({ itemId: inventory.itemId, quantity: inventory.quantity })
        .from(inventory)
        .where(eq(inventory.distributorOrderId, input.distributorOrderId));

      for (const stored of alreadyStored) {
        if (stored.itemId) {
          const currentAllowed = allowedQuantities.get(stored.itemId) || 0;
          allowedQuantities.set(stored.itemId, Math.max(0, currentAllowed - stored.quantity));
        }
      }

      // 3. Validate input items against remaining allowed quantities
      const itemsToCreate = [];
      for (const i of input.items) {
        const allowed = allowedQuantities.get(i.itemId) || 0;
        if (i.quantity > allowed) {
          throw new BadRequestError(
            `Cannot store ${i.quantity} of item ${i.itemId}. Only ${allowed} remaining un-stored accepted items for this order.`,
          );
        }

        // Deduct from allowed so we validate correctly if the same itemId appears multiple times in input
        allowedQuantities.set(i.itemId, allowed - i.quantity);

        itemsToCreate.push({
          distributorOrderId: input.distributorOrderId,
          itemId: i.itemId,
          quantity: i.quantity,
          location: i.location,
          status: 'in_stock' as const,
          expirationDate: i.expirationDate ? new Date(i.expirationDate) : undefined,
        });
      }

      return await tx.insert(inventory).values(itemsToCreate as NewInventory[]).returning();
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
