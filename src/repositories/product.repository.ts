import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { products, Product, NewProduct, items, productCategories, categories } from '../entities';
import { eq, ilike, asc, and, inArray } from 'drizzle-orm';
import { IProductRepository } from '../interfaces/repositories/product.repository.interface';

export class ProductRepository implements IProductRepository {
  async findAll(filters: {
    search?: string;
    isLive?: boolean;
    category?: string;
    type?: string;
    distributorId?: string;
    sourceId?: string;
  }): Promise<Product[]> {
    const query = db
      .select({
        id: products.id,
        productId: products.productId,
        itemId: products.itemId,
        merchandisingName: products.merchandisingName,
        description: products.description,
        marginSugPrice: products.marginSugPrice,
        sellingPrice: products.sellingPrice,
        finalMargin: products.finalMargin,
        isLive: products.isLive,
        position: products.position,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
      })
      .from(products)
      .orderBy(asc(products.position));

    let needsItemsJoin = false;
    let needsCategoryJoin = false;

    if (filters.distributorId || filters.sourceId) {
      needsItemsJoin = true;
    }
    if (filters.category) {
      needsCategoryJoin = true;
    }

    if (needsItemsJoin) {
      query.innerJoin(items, eq(products.itemId, items.id));
    }
    if (needsCategoryJoin) {
      query
        .innerJoin(productCategories, eq(products.id, productCategories.productId))
        .innerJoin(categories, eq(productCategories.categoryId, categories.id));
    }

    const conditions = [];

    if (filters.search) {
      conditions.push(ilike(products.merchandisingName, `%${filters.search}%`));
    }

    if (filters.isLive !== undefined) {
      conditions.push(eq(products.isLive, filters.isLive));
    }

    if (filters.distributorId) {
      conditions.push(eq(items.distributorId, filters.distributorId));
    }

    if (filters.sourceId) {
      conditions.push(eq(items.sourceId, filters.sourceId));
    }

    if (filters.category) {
      conditions.push(eq(categories.id, filters.category)); // Assuming category filter is an ID
    }

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    return await query;
  }

  async findById(id: string): Promise<Product | null> {
    const result = await db.select().from(products).where(eq(products.id, id)).limit(1);

    return result[0] || null;
  }

  async findByIds(ids: string[]): Promise<Product[]> {
    if (!ids.length) return [];
    // using inArray from drizzle-orm, need to import it if it's not there. Or we can import it.
    // Let's use inArray. Wait, I should make sure inArray is imported. I will do it in another tool call.
    return db.select().from(products).where(inArray(products.id, ids));
  }

  async findByIdOrThrow(id: string): Promise<Product> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }


  async create(product: NewProduct): Promise<Product> {
    const [created] = await db.insert(products).values(product).returning();
    return created;
  }

  async update(productId: string, updateData: Partial<Product>): Promise<Product | null> {
    const [updated] = await db
      .update(products)
      .set({ ...updateData, updatedAt: new Date() })
      .where(eq(products.id, productId))
      .returning();

    return updated || null;
  }

  async bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void> {
    await db.transaction(async (tx) => {
      for (const update of updates) {
        await tx
          .update(products)
          .set({ position: update.position, updatedAt: new Date() })
          .where(eq(products.id, update.id));
      }
    });
  }

  async delete(id: string): Promise<void> {
    await db.delete(products).where(eq(products.id, id));
  }
}
