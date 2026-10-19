import { Inventory, NewInventory } from '../../entities/inventory.entity';
import { Transaction } from '../../db/connection';

export interface IInventoryRepository {
  findAll(filters?: {
    itemId?: string;
    location?: string;
    distributorOrderId?: string;
    search?: string;
    itemCode?: string;
    orderCode?: string;
    distributorCode?: string;
  }): Promise<Record<string, unknown>[]>;
  findById(id: string): Promise<Inventory | null>;
  findByIdOrThrow(id: string): Promise<Inventory>;
  create(data: NewInventory): Promise<Inventory>;
  update(id: string, data: Partial<Inventory>, tx?: Transaction): Promise<Inventory | null>;
  delete(id: string): Promise<void>;
  bulkCreate(data: NewInventory[]): Promise<Inventory[]>;
  replaceInventory(deleteId: string, newRecords: NewInventory[]): Promise<Inventory[]>;
  getLocations(): Promise<string[]>;
}
