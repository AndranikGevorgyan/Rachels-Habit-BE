import { db } from '../db/connection';
import { categories, products, productCategories, items } from '../entities';
import { eq, sql, asc } from 'drizzle-orm';
import { BadRequestError } from '../shared/errors/app-error';

import {
  ICategoryRepository,
  CategoryWithProducts,
} from '../interfaces/repositories/category.repository.interface';

export class CategoryRepository implements ICategoryRepository {
  async findAll(): Promise<CategoryWithProducts[]> {
    const result = await db
      .select({
        id: categories.id,
        name: categories.name,
        position: categories.position,
        createdAt: categories.createdAt,
        updatedAt: categories.updatedAt,
        products: sql`coalesce(
          json_agg(
            json_build_object(
              'id', ${products.id},
              'name', ${products.merchandisingName},
              'isLive', ${products.isLive},
              'merchandiseWeight', coalesce(${items.merchandiseWeight}, '')
            )
          ) filter (where ${products.id} is not null),
          '[]'::json
        )`,
      })
      .from(categories)
      .leftJoin(productCategories, eq(categories.id, productCategories.categoryId))
      .leftJoin(products, eq(productCategories.productId, products.id))
      .leftJoin(items, eq(products.itemId, items.id))
      .groupBy(categories.id)
      .orderBy(asc(categories.position), asc(categories.name));

    return result as CategoryWithProducts[];
  }

  async create(name: string, position?: number) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(categories)
        .where(eq(categories.name, name))
        .limit(1);

      if (existing) {
        throw new BadRequestError(`Category ${name} already exists`);
      }

      let finalPos = position;
      if (finalPos === undefined) {
        const [maxPos] = await tx
          .select({ max: sql<number>`COALESCE(MAX(${categories.position}), 0)` })
          .from(categories);
        finalPos = Number(maxPos?.max ?? 0) + 1;
      }

      const [category] = await tx
        .insert(categories)
        .values({ name, position: finalPos })
        .returning();
      return category;
    });
  }

  async update(id: string, data: string | { name?: string; position?: number }) {
    const name = typeof data === 'string' ? data : data.name;
    const position = typeof data === 'object' ? data.position : undefined;

    if (name) {
      const [existing] = await db
        .select()
        .from(categories)
        .where(sql`${categories.name} = ${name} AND ${categories.id} != ${id}`)
        .limit(1);

      if (existing) {
        throw new BadRequestError(`Category ${name} already exists`);
      }
    }

    const updatePayload: Record<string, unknown> = { updatedAt: new Date() };
    if (name !== undefined) updatePayload.name = name;
    if (position !== undefined) updatePayload.position = position;

    const [updated] = await db
      .update(categories)
      .set(updatePayload)
      .where(eq(categories.id, id))
      .returning();

    return updated || null;
  }

  async bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void> {
    await db.transaction(async (tx) => {
      for (const update of updates) {
        await tx
          .update(categories)
          .set({ position: update.position, updatedAt: new Date() })
          .where(eq(categories.id, update.id));
      }
    });
  }

  async delete(id: string) {
    await db.delete(categories).where(eq(categories.id, id));
  }
}
