import { NotFoundError } from '../shared/errors/app-error';
import { db, Transaction } from '../db/connection';
import { inventory, Inventory, NewInventory } from '../entities';
import { eq, and, gt } from 'drizzle-orm';
import { IInventoryRepository } from '../interfaces/repositories/inventory.repository.interface';

export class InventoryRepository implements IInventoryRepository {
  async findAll(filters?: {
    itemId?: string;
    location?: string;
    distributorOrderId?: string;
    search?: string;
    itemCode?: string;
    orderCode?: string;
    distributorCode?: string;
  }): Promise<Record<string, unknown>[]> {
    const conditions = [];

    if (filters?.itemId) {
      conditions.push(eq(inventory.itemId, filters.itemId));
    }
    if (filters?.location) {
      conditions.push(eq(inventory.location, filters.location));
    }
    if (filters?.distributorOrderId) {
      conditions.push(eq(inventory.distributorOrderId, filters.distributorOrderId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rawInventory = await db.query.inventory.findMany({
      where: whereClause,
      with: {
        item: {
          with: {
            distributor: true,
            source: true,
            category: true,
            subcategory: true,
          },
        },
        distributorOrder: true,
      },
    });

    let mapped = rawInventory.map((inv) => ({
      id: inv.id,
      itemId: inv.itemId,
      itemCode: inv.item?.itemCode || null,
      itemName: inv.item?.name || null,
      distributorOrderId: inv.distributorOrderId || null,
      orderCode: inv.distributorOrder?.orderCode || null,
      distributorName: inv.item?.distributor?.name || null,
      distributorCode: inv.item?.distributor?.distributorCode || null,
      sourceName: inv.item?.source?.name || null,
      sourceCode: inv.item?.source?.sourceCode || null,
      category: inv.item?.category?.name || null,
      categoryPosition: inv.item?.category?.position ?? 999999,
      subcategory: inv.item?.subcategory?.name || null,
      subcategoryPosition: inv.item?.subcategory?.position ?? 999999,
      deliveryDate: inv.distributorOrder?.deliveryDate || null,
      purchased: inv.distributorOrder?.createdAt || inv.createdAt,
      buyingPrice: inv.item?.buyingPrice || 0,
      quantity: inv.quantity,
      unit: inv.item?.singleItemUnit || inv.item?.buyingUnit || null,
      buyingUnit: inv.item?.buyingUnit || null,
      singleItemUnit: inv.item?.singleItemUnit || null,
      merchandiseWeight: inv.item?.merchandiseWeight || '',
      totalCaseWeight: inv.item?.merchandiseWeight || '',
      total_case_weight: inv.item?.merchandiseWeight || '',
      location: inv.location,
      expirationDate: inv.expirationDate,
      address: inv.item?.distributor?.address || null,
      status: inv.status,
    }));

    if (filters?.itemCode) {
      const code = filters.itemCode.trim().toLowerCase();
      mapped = mapped.filter((inv) => inv.itemCode?.toLowerCase().includes(code));
    }

    if (filters?.orderCode) {
      const code = filters.orderCode.trim().toLowerCase();
      mapped = mapped.filter((inv) => inv.orderCode?.toLowerCase().includes(code));
    }

    if (filters?.distributorCode) {
      const code = filters.distributorCode.trim().toLowerCase();
      mapped = mapped.filter((inv) => inv.distributorCode?.toLowerCase().includes(code));
    }

    if (filters?.search) {
      const search = filters.search.trim().toLowerCase();
      mapped = mapped.filter(
        (inv) =>
          inv.itemName?.toLowerCase().includes(search) ||
          inv.itemCode?.toLowerCase().includes(search) ||
          inv.orderCode?.toLowerCase().includes(search) ||
          inv.distributorName?.toLowerCase().includes(search) ||
          inv.distributorCode?.toLowerCase().includes(search) ||
          inv.sourceName?.toLowerCase().includes(search) ||
          inv.sourceCode?.toLowerCase().includes(search) ||
          inv.location?.toLowerCase().includes(search),
      );
    }

    return mapped;
  }

  async findById(id: string, tx?: Transaction): Promise<Inventory | null> {
    const exec = tx || db;
    const result = await exec.select().from(inventory).where(eq(inventory.id, id)).limit(1);
    return result[0] || null;
  }

  async findByIdForUpdate(id: string, tx: Transaction): Promise<Inventory | null> {
    const result = await tx
      .select()
      .from(inventory)
      .where(eq(inventory.id, id))
      .for('update')
      .limit(1);
    return result[0] || null;
  }

  /** Locks and returns all positive in-stock inventory rows for an item ordered FIFO. */
  async findInStockByItemIdForUpdate(itemId: string, tx: Transaction): Promise<Inventory[]> {
    const rows = await tx
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.itemId, itemId),
          eq(inventory.status, 'in_stock'),
          gt(inventory.quantity, 0),
        ),
      )
      .for('update');

    return rows.sort((a, b) => {
      if (a.expirationDate && b.expirationDate) {
        return new Date(a.expirationDate).getTime() - new Date(b.expirationDate).getTime();
      }
      if (a.expirationDate) return -1;
      if (b.expirationDate) return 1;
      const createdDiff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (createdDiff !== 0) return createdDiff;
      return (a.location || '').localeCompare(b.location || '');
    });
  }

  async findByIdOrThrow(id: string, tx?: Transaction): Promise<Inventory> {
    const record = await this.findById(id, tx);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }

  async create(data: NewInventory, tx?: Transaction): Promise<Inventory> {
    const exec = tx || db;
    const [created] = await exec.insert(inventory).values(data).returning();
    return created;
  }

  async update(id: string, data: Partial<Inventory>, tx?: Transaction): Promise<Inventory | null> {
    const exec = tx || db;
    const [updated] = await exec
      .update(inventory)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(inventory.id, id))
      .returning();
    return updated || null;
  }

  async delete(id: string): Promise<void> {
    await db.delete(inventory).where(eq(inventory.id, id));
  }

  async bulkCreate(data: NewInventory[]): Promise<Inventory[]> {
    return db.insert(inventory).values(data).returning();
  }

  async replaceInventory(deleteId: string, newRecords: NewInventory[]): Promise<Inventory[]> {
    return await db.transaction(async (tx) => {
      await tx.delete(inventory).where(eq(inventory.id, deleteId));
      return await tx.insert(inventory).values(newRecords).returning();
    });
  }

  async getLocations(): Promise<string[]> {
    // Note: The 'coolers' table represents customer delivery boxes, not warehouse storage locations.
    // For now, return static warehouse locations. A dedicated 'locations' table can be added later if needed.
    return ['Warehouse', 'Front Store', 'Walk-in Cooler', 'Freezer'];
  }
}
