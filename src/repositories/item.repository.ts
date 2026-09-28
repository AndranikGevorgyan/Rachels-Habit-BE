import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { items, Item, NewItem } from '../entities';
import { eq, ilike, and } from 'drizzle-orm';
import { IItemRepository } from '../interfaces/repositories/item.repository.interface';

export class ItemRepository implements IItemRepository {
  async findAll(filters?: {
    search?: string;
    categoryId?: string;
    subcategoryId?: string;
    distributorId?: string;
    sourceId?: string;
  }): Promise<Item[]> {
    const conditions = [eq(items.isArchived, false)];

    if (filters?.search) {
      conditions.push(ilike(items.name, `%${filters.search}%`));
    }
    if (filters?.categoryId) {
      conditions.push(eq(items.categoryId, filters.categoryId));
    }
    if (filters?.subcategoryId) {
      conditions.push(eq(items.subcategoryId, filters.subcategoryId));
    }
    if (filters?.distributorId) {
      conditions.push(eq(items.distributorId, filters.distributorId));
    }
    if (filters?.sourceId) {
      conditions.push(eq(items.sourceId, filters.sourceId));
    }

    const query = db.select().from(items);

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    return query;
  }

  async findById(id: string): Promise<Item | null> {
    const result = await db.select().from(items).where(eq(items.id, id)).limit(1);
    return result[0] || null;
  }
  async findByIdOrThrow(id: string): Promise<Item> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }

  async create(data: NewItem): Promise<Item> {
    const [created] = await db.insert(items).values(data).returning();
    return created;
  }

  async update(id: string, data: Partial<Item>): Promise<Item | null> {
    const [updated] = await db
      .update(items)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(items.id, id))
      .returning();
    return updated || null;
  }

  async delete(id: string): Promise<void> {
    await db.update(items).set({ isArchived: true, updatedAt: new Date() }).where(eq(items.id, id));
  }
}
