import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import {
  items,
  Item,
  NewItem,
  categories,
  subcategories,
  distributors,
  sources,
} from '../entities';
import { eq, ilike, and, or } from 'drizzle-orm';
import { IItemRepository } from '../interfaces/repositories/item.repository.interface';

export class ItemRepository implements IItemRepository {
  async findAll(filters?: {
    search?: string;
    itemCode?: string;
    distributorCode?: string;
    sourceCode?: string;
    category?: string;
    categoryId?: string;
    subcategoryId?: string;
    distributorId?: string;
    sourceId?: string;
  }): Promise<Item[]> {
    const conditions = [eq(items.isArchived, false)];

    if (filters?.search) {
      const searchPattern = `%${filters.search.trim()}%`;
      const searchCondition = or(
        ilike(items.name, searchPattern),
        ilike(items.merchandisingName, searchPattern),
        ilike(items.itemCode, searchPattern),
        ilike(distributors.distributorCode, searchPattern),
        ilike(distributors.name, searchPattern),
        ilike(sources.sourceCode, searchPattern),
        ilike(sources.name, searchPattern),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }
    if (filters?.itemCode) {
      conditions.push(ilike(items.itemCode, `%${filters.itemCode.trim()}%`));
    }
    if (filters?.distributorCode) {
      conditions.push(ilike(distributors.distributorCode, `%${filters.distributorCode.trim()}%`));
    }
    if (filters?.sourceCode) {
      conditions.push(ilike(sources.sourceCode, `%${filters.sourceCode.trim()}%`));
    }
    if (filters?.category) {
      conditions.push(ilike(categories.name, filters.category));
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

    const query = db
      .select({
        item: items,
        category: categories,
        subcategory: subcategories,
        distributor: distributors,
        source: sources,
      })
      .from(items)
      .leftJoin(categories, eq(items.categoryId, categories.id))
      .leftJoin(subcategories, eq(items.subcategoryId, subcategories.id))
      .leftJoin(distributors, eq(items.distributorId, distributors.id))
      .leftJoin(sources, eq(items.sourceId, sources.id));

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    const results = await query;
    return results.map((r) => ({
      ...r.item,
      merchandiseWeight: r.item.merchandiseWeight || '',
      totalCaseWeight: r.item.merchandiseWeight || '',
      total_case_weight: r.item.merchandiseWeight || '',
      category: r.category,
      subcategory: r.subcategory,
      distributor: r.distributor,
      source: r.source,
    }));
  }

  async findById(id: string): Promise<Item | null> {
    const result = await db.query.items.findFirst({
      where: eq(items.id, id),
      with: {
        category: true,
        subcategory: true,
        distributor: true,
        source: true,
      },
    });

    if (!result) return null;
    return {
      ...result,
      merchandiseWeight: result.merchandiseWeight || '',
      totalCaseWeight: result.merchandiseWeight || '',
      total_case_weight: result.merchandiseWeight || '',
    };
  }
  async findByIdOrThrow(id: string): Promise<Item> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }

  async create(data: NewItem): Promise<Item> {
    const [created] = await db.insert(items).values(data).returning();
    return {
      ...created,
      merchandiseWeight: created.merchandiseWeight || '',
      totalCaseWeight: created.merchandiseWeight || '',
      total_case_weight: created.merchandiseWeight || '',
    };
  }

  async update(id: string, data: Partial<Item>): Promise<Item | null> {
    const [updated] = await db
      .update(items)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(items.id, id))
      .returning();
    if (!updated) return null;
    return {
      ...updated,
      merchandiseWeight: updated.merchandiseWeight || '',
      totalCaseWeight: updated.merchandiseWeight || '',
      total_case_weight: updated.merchandiseWeight || '',
    };
  }

  async delete(id: string): Promise<void> {
    await db.update(items).set({ isArchived: true, updatedAt: new Date() }).where(eq(items.id, id));
  }
}
