/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from '../db/connection';
import {
  products,
  categories,
  productCategories,
  Product,
  NewProduct,
  ProductWithCategories,
  Category,
  orders,
  orderItems,
  roles,
} from '../entities';
import { eq, and, ilike, sql, asc, desc } from 'drizzle-orm';

import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import { getBaseSupplierQuery } from '../helpers/product.helper';

export class ProductRepository implements IProductRepository {
  async findAll(filters: {
    category?: string;
    type?: string;
    search?: string;
    isLive?: boolean;
    distributorId?: string;
    sourceId?: string;
  }): Promise<ProductWithCategories[]> {
    const query = db
      .select({
        id: products.id,
        name: products.name,
        type: products.type,
        description: products.description,
        imageUrl: products.imageUrl,
        inventoryType: products.inventoryType,
        stock: products.stock,
        inStock: products.inStock,
        distributorId: products.distributorId,
        sourceId: products.sourceId,
        subCategory: products.subCategory,
        merchandisingName: products.merchandisingName,
        images: products.images,
        buyingUnit: products.buyingUnit,
        buyingPrice: products.buyingPrice,
        contents: products.contents,
        singleItemUnit: products.singleItemUnit,
        weightPerPieceOz: products.weightPerPieceOz,
        lbsPerCase: products.lbsPerCase,
        unitsPerCase: products.unitsPerCase,
        costPerUnit: products.costPerUnit,
        marginSugPrice: products.marginSugPrice,
        sellingPrice: products.sellingPrice,
        finalMargin: products.finalMargin,
        isLive: products.isLive,
        position: products.position,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
        categories: sql<
          string[]
        >`coalesce(array_agg(${categories.name}) filter (where ${categories.name} is not null), ARRAY[]::varchar[])`,
      })
      .from(products)
      .leftJoin(productCategories, eq(products.id, productCategories.productId))
      .leftJoin(categories, eq(categories.id, productCategories.categoryId))
      .groupBy(products.id);

    const conditions = [];

    if (filters.category) {
      const matchingProductIdsSubquery = db
        .select({ id: productCategories.productId })
        .from(productCategories)
        .innerJoin(categories, eq(categories.id, productCategories.categoryId))
        .where(eq(categories.name, filters.category));

      conditions.push(sql`${products.id} in ${matchingProductIdsSubquery}`);
    }

    if (filters.type) {
      conditions.push(eq(products.type, filters.type));
    }

    if (filters.distributorId) {
      conditions.push(eq(products.distributorId, filters.distributorId));
    }

    if (filters.sourceId) {
      conditions.push(eq(products.sourceId, filters.sourceId));
    }

    if (filters.search) {
      conditions.push(ilike(products.name, `%${filters.search}%`));
    }

    if (filters.isLive !== undefined) {
      conditions.push(eq(products.isLive, filters.isLive));
    }

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    return query.orderBy(asc(products.position), desc(products.createdAt));
  }

  async findById(id: string): Promise<ProductWithCategories | null> {
    const [result] = await db
      .select({
        id: products.id,
        name: products.name,
        type: products.type,
        description: products.description,
        imageUrl: products.imageUrl,
        inventoryType: products.inventoryType,
        stock: products.stock,
        inStock: products.inStock,
        distributorId: products.distributorId,
        sourceId: products.sourceId,
        subCategory: products.subCategory,
        merchandisingName: products.merchandisingName,
        images: products.images,
        buyingUnit: products.buyingUnit,
        buyingPrice: products.buyingPrice,
        contents: products.contents,
        singleItemUnit: products.singleItemUnit,
        weightPerPieceOz: products.weightPerPieceOz,
        lbsPerCase: products.lbsPerCase,
        unitsPerCase: products.unitsPerCase,
        costPerUnit: products.costPerUnit,
        marginSugPrice: products.marginSugPrice,
        sellingPrice: products.sellingPrice,
        finalMargin: products.finalMargin,
        isLive: products.isLive,
        position: products.position,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
        categories: sql<
          string[]
        >`coalesce(array_agg(${categories.name}) filter (where ${categories.name} is not null), ARRAY[]::varchar[])`,
      })
      .from(products)
      .leftJoin(productCategories, eq(products.id, productCategories.productId))
      .leftJoin(categories, eq(categories.id, productCategories.categoryId))
      .where(eq(products.id, id))
      .groupBy(products.id)
      .limit(1);

    return result || null;
  }

  async create(product: NewProduct, categoryNames?: string[]): Promise<Product> {
    return db.transaction(async (tx) => {
      const [insertedProduct] = await tx.insert(products).values(product).returning();

      if (categoryNames && categoryNames.length > 0) {
        // Find existing categories
        const existingCats = await tx
          .select()
          .from(categories)
          .where(
            sql`${categories.name} IN (${sql.join(
              categoryNames.map((n) => sql`${n}`),
              sql`, `,
            )})`,
          );
        const existingCatNames = existingCats.map((c) => c.name);

        // Find missing categories
        const missingCatNames = categoryNames.filter((name) => !existingCatNames.includes(name));
        let newCats: Category[] = [];
        if (missingCatNames.length > 0) {
          newCats = await tx
            .insert(categories)
            .values(missingCatNames.map((name) => ({ name })))
            .returning();
        }

        // Combine all and insert into productCategories
        const allCats = [...existingCats, ...newCats];
        await tx.insert(productCategories).values(
          allCats.map((cat) => ({
            productId: insertedProduct.id,
            categoryId: cat.id,
          })),
        );
      }

      return insertedProduct;
    });
  }

  async update(
    productId: string,
    updateData: Partial<Product>,
    categoryNames?: string[],
  ): Promise<Product | null> {
    return db.transaction(async (tx) => {
      const [updatedProduct] = await tx
        .update(products)
        .set({ ...updateData, updatedAt: new Date() })
        .where(eq(products.id, productId))
        .returning();

      if (!updatedProduct) {
        return null;
      }

      if (categoryNames && categoryNames.length > 0) {
        // Delete old associations
        await tx.delete(productCategories).where(eq(productCategories.productId, productId));

        // Find existing categories
        const existingCats = await tx
          .select()
          .from(categories)
          .where(
            sql`${categories.name} IN (${sql.join(
              categoryNames.map((n) => sql`${n}`),
              sql`, `,
            )})`,
          );
        const existingCatNames = existingCats.map((c) => c.name);

        // Find missing categories
        const missingCatNames = categoryNames.filter((name) => !existingCatNames.includes(name));
        let newCats: Category[] = [];
        if (missingCatNames.length > 0) {
          newCats = await tx
            .insert(categories)
            .values(missingCatNames.map((name) => ({ name })))
            .returning();
        }

        // Combine all and insert into productCategories
        const allCats = [...existingCats, ...newCats];
        await tx.insert(productCategories).values(
          allCats.map((cat) => ({
            productId: updatedProduct.id,
            categoryId: cat.id,
          })),
        );
      }

      return updatedProduct;
    });
  }

  async findSuppliersByProduct(productId: string): Promise<any[]> {
    return getBaseSupplierQuery()
      .where(
        and(
          eq(orders.type, 'distributor'),
          eq(orders.status, 'delivered'),
          eq(roles.name, 'distributor'),
          eq(orderItems.productId, productId),
        ),
      )
      .orderBy(sql`${orders.updatedAt} DESC`);
  }

  async findAllSuppliersHistory(): Promise<any[]> {
    return getBaseSupplierQuery()
      .where(
        and(
          eq(orders.type, 'distributor'),
          eq(orders.status, 'delivered'),
          eq(roles.name, 'distributor'),
        ),
      )
      .orderBy(sql`${orders.updatedAt} DESC`);
  }

  async updateStock(productId: string, stock: number): Promise<Product | null> {
    const inStock = stock > 0;
    const [updated] = await db
      .update(products)
      .set({ stock, inStock, updatedAt: new Date() })
      .where(eq(products.id, productId))
      .returning();
    return updated || null;
  }

  async bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void> {
    await db.transaction(async (tx) => {
      await Promise.all(
        updates.map((update) =>
          tx
            .update(products)
            .set({ position: update.position, updatedAt: new Date() })
            .where(eq(products.id, update.id)),
        ),
      );
    });
  }
}
