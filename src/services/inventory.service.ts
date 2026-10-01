import { IInventoryRepository } from '../interfaces/repositories/inventory.repository.interface';
import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import {
  CreateInventoryInput,
  UpdateInventoryInput,
  GetInventoryQueryInput,
  StoreInventoryInput,
  SplitInventoryInput,
} from '../dtos/inventory.dto';
import { Inventory, NewInventory } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export class InventoryService {
  constructor(
    private readonly inventoryRepository: IInventoryRepository,
    private readonly productRepository: IProductRepository,
  ) {}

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
    const itemsToCreate = [];

    const productIds = input.items.map((i) => i.productId);
    const products = await this.productRepository.findByIds(productIds);
    const productMap = new Map(products.map((p) => [p.id, p]));

    for (const i of input.items) {
      const product = productMap.get(i.productId);
      if (!product) {
        throw new NotFoundError(`Product with ID ${i.productId} not found`);
      }

      itemsToCreate.push({
        distributorOrderId: input.distributorOrderId,
        itemId: product.itemId,
        quantity: i.quantity,
        location: i.location,
        status: 'in_stock' as const,
        expirationDate: i.expirationDate ? new Date(i.expirationDate) : undefined,
      });
    }

    return this.inventoryRepository.bulkCreate(itemsToCreate as NewInventory[]);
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
}
