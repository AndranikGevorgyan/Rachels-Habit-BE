import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import {
  products,
  Product,
  NewProduct,
  items,
  productCategories,
  categories,
  distributors,
  sources,
} from '../entities';
import { eq, ilike, asc, and, inArray, or } from 'drizzle-orm';
import { IProductRepository } from '../interfaces/repositories/product.repository.interface';

export class ProductRepository implements IProductRepository {
  async findAll(filters: {
    search?: string;
    itemCode?: string;
    productId?: string;
    distributorCode?: string;
    sourceCode?: string;
    isLive?: boolean;
    category?: string;
    type?: string;
    distributorId?: string;
    sourceId?: string;
  }): Promise<Record<string, unknown>[]> {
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
        saleMode: products.saleMode,
        position: products.position,
        preOrderInformation: products.preOrderInformation,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
        item: items,
      })
      .from(products)
      .leftJoin(items, eq(products.itemId, items.id))
      .leftJoin(distributors, eq(items.distributorId, distributors.id))
      .leftJoin(sources, eq(items.sourceId, sources.id))
      .orderBy(asc(products.position));

    let needsCategoryJoin = false;

    if (filters.category) {
      needsCategoryJoin = true;
    }

    if (needsCategoryJoin) {
      query
        .innerJoin(productCategories, eq(products.id, productCategories.productId))
        .innerJoin(categories, eq(productCategories.categoryId, categories.id));
    }

    const conditions = [eq(products.isArchived, false)];

    if (filters.search) {
      const searchPattern = `%${filters.search.trim()}%`;
      const searchCondition = or(
        ilike(products.merchandisingName, searchPattern),
        ilike(products.productId, searchPattern),
        ilike(items.name, searchPattern),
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

    if (filters.itemCode) {
      conditions.push(ilike(items.itemCode, `%${filters.itemCode.trim()}%`));
    }

    if (filters.productId) {
      conditions.push(ilike(products.productId, `%${filters.productId.trim()}%`));
    }

    if (filters.distributorCode) {
      conditions.push(ilike(distributors.distributorCode, `%${filters.distributorCode.trim()}%`));
    }

    if (filters.sourceCode) {
      conditions.push(ilike(sources.sourceCode, `%${filters.sourceCode.trim()}%`));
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
      conditions.push(ilike(categories.name, filters.category));
    }

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    const rows = await query;
    return rows.map((r) => {
      const weight = r.item?.merchandiseWeight || '';
      return {
        ...r,
        merchandiseWeight: weight,
        totalCaseWeight: weight,
        total_case_weight: weight,
        item: r.item
          ? {
              ...r.item,
              merchandiseWeight: weight,
              totalCaseWeight: weight,
              total_case_weight: weight,
            }
          : null,
      };
    });
  }

  async findById(id: string): Promise<Record<string, unknown> | null> {
    const result = await db.query.products.findFirst({
      where: eq(products.id, id),
      with: {
        item: true,
      },
    });

    if (!result) return null;
    const weight = result.item?.merchandiseWeight || '';
    return {
      ...result,
      merchandiseWeight: weight,
      totalCaseWeight: weight,
      total_case_weight: weight,
      item: result.item
        ? {
            ...result.item,
            merchandiseWeight: weight,
            totalCaseWeight: weight,
            total_case_weight: weight,
          }
        : null,
    };
  }

  async findByIds(ids: string[]): Promise<Product[]> {
    if (!ids.length) return [];
    return db.select().from(products).where(inArray(products.id, ids));
  }

  async findByIdOrThrow(id: string): Promise<Product> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record as unknown as Product;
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
    await db
      .update(products)
      .set({ isArchived: true, isLive: false, updatedAt: new Date() })
      .where(eq(products.id, id));
  }
}
