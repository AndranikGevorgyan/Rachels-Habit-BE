import { eq, asc, sql } from 'drizzle-orm';
import { db } from '../db/connection';
import { subcategories, Subcategory, NewSubcategory } from '../entities/subcategory.entity';
import { ISubcategoryRepository } from '../interfaces/repositories/subcategory.repository.interface';

export class SubcategoryRepository implements ISubcategoryRepository {
  async create(data: NewSubcategory): Promise<Subcategory> {
    let finalPos = data.position;
    if (finalPos === undefined) {
      const [maxPos] = await db
        .select({ max: sql<number>`COALESCE(MAX(${subcategories.position}), 0)` })
        .from(subcategories)
        .where(eq(subcategories.categoryId, data.categoryId));
      finalPos = Number(maxPos?.max ?? 0) + 1;
    }
    const [subcategory] = await db
      .insert(subcategories)
      .values({ ...data, position: finalPos })
      .returning();
    return subcategory;
  }

  async findById(id: string): Promise<Subcategory | null> {
    const result = await db.select().from(subcategories).where(eq(subcategories.id, id));
    return result[0] || null;
  }

  async findAll(categoryId?: string): Promise<Subcategory[]> {
    if (categoryId) {
      return db
        .select()
        .from(subcategories)
        .where(eq(subcategories.categoryId, categoryId))
        .orderBy(asc(subcategories.position), asc(subcategories.name));
    }
    return db
      .select()
      .from(subcategories)
      .orderBy(asc(subcategories.position), asc(subcategories.name));
  }

  async update(id: string, data: Partial<NewSubcategory>): Promise<Subcategory | null> {
    const [subcategory] = await db
      .update(subcategories)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(subcategories.id, id))
      .returning();
    return subcategory || null;
  }

  async bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void> {
    await db.transaction(async (tx) => {
      for (const update of updates) {
        await tx
          .update(subcategories)
          .set({ position: update.position, updatedAt: new Date() })
          .where(eq(subcategories.id, update.id));
      }
    });
  }

  async delete(id: string): Promise<boolean> {
    const [deleted] = await db.delete(subcategories).where(eq(subcategories.id, id)).returning();
    return !!deleted;
  }
}
