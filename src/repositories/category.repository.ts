/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from '../db/connection';
import { categories, products, productCategories } from '../entities';
import { eq, sql } from 'drizzle-orm';
import { BadRequestError } from '../shared/errors/app-error';

export interface CategoryWithProducts {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  products: unknown[];
}

export class CategoryRepository {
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
              'name', ${products.name},
              'type', ${products.type},
              'distributorPrice', ${products.distributorPrice},
              'customerPrice', ${products.customerPrice},
              'imageUrl', ${products.imageUrl},
              'inStock', ${products.inStock}
            )
          ) filter (where ${products.id} is not null),
          '[]'::json
        )`,
      })
      .from(categories)
      .leftJoin(productCategories, eq(categories.id, productCategories.categoryId))
      .leftJoin(products, eq(productCategories.productId, products.id))
      .groupBy(categories.id);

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
}
