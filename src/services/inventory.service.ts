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

    const grouped = rawInventory.reduce(
      (acc, item) => {
        const cat = (item.category as string) || 'Uncategorized';
        if (!acc[cat]) {
          acc[cat] = [];
        }
        (acc[cat] as unknown[]).push(item);
        return acc;
      },
      {} as Record<string, unknown[]>,
    );

    return Object.keys(grouped).map((category) => ({
      category,
      items: grouped[category],
    }));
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
