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
  findById(id: string, tx?: Transaction): Promise<Inventory | null>;
  findByIdForUpdate(id: string, tx: Transaction): Promise<Inventory | null>;
  findInStockByItemIdForUpdate(itemId: string, tx: Transaction): Promise<Inventory[]>;
  findByIdOrThrow(id: string, tx?: Transaction): Promise<Inventory>;
  create(data: NewInventory, tx?: Transaction): Promise<Inventory>;
  update(id: string, data: Partial<Inventory>, tx?: Transaction): Promise<Inventory | null>;
  delete(id: string): Promise<void>;
  bulkCreate(data: NewInventory[]): Promise<Inventory[]>;
  replaceInventory(deleteId: string, newRecords: NewInventory[]): Promise<Inventory[]>;
  getLocations(): Promise<string[]>;
}
