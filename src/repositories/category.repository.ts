import { db } from '../db/connection';
import { categories, products, productCategories } from '../entities';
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
        createdAt: categories.createdAt,
        updatedAt: categories.updatedAt,
        products: sql`coalesce(
          json_agg(
            json_build_object(
              'id', ${products.id},
              'name', ${products.merchandisingName},
              'isLive', ${products.isLive}
            )
          ) filter (where ${products.id} is not null),
          '[]'::json
        )`,
      })
      .from(categories)
      .leftJoin(productCategories, eq(categories.id, productCategories.categoryId))
      .leftJoin(products, eq(productCategories.productId, products.id))
      .groupBy(categories.id)
      .orderBy(
        sql`
          CASE ${categories.name}
            WHEN 'Protein' THEN 1
            WHEN 'Vegetables' THEN 2
            WHEN 'Fruits' THEN 3
            WHEN 'Grain' THEN 4
            WHEN 'Pantry' THEN 5
            ELSE 6
          END ASC
        `,
        asc(categories.name),
      );

    return result as CategoryWithProducts[];
  }

  async create(name: string) {
    const [existing] = await db.select().from(categories).where(eq(categories.name, name)).limit(1);

    if (existing) {
      throw new BadRequestError(`Category ${name} already exists`);
    }

    const [category] = await db.insert(categories).values({ name }).returning();
    return category;
  }

  async update(id: string, name: string) {
    const [existing] = await db
      .select()
      .from(categories)
      .where(sql`${categories.name} = ${name} AND ${categories.id} != ${id}`)
      .limit(1);

    if (existing) {
      throw new BadRequestError(`Category ${name} already exists`);
    }

    const [updated] = await db
      .update(categories)
      .set({ name, updatedAt: new Date() })
      .where(eq(categories.id, id))
      .returning();

    return updated || null;
  }

  async delete(id: string) {
    await db.delete(categories).where(eq(categories.id, id));
  }
}
