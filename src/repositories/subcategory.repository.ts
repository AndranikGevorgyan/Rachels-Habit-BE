import { eq } from 'drizzle-orm';
import { db } from '../db/connection';
import { subcategories, Subcategory, NewSubcategory } from '../entities/subcategory.entity';
import { ISubcategoryRepository } from '../interfaces/repositories/subcategory.repository.interface';

export class SubcategoryRepository implements ISubcategoryRepository {
  async create(data: NewSubcategory): Promise<Subcategory> {
    const [subcategory] = await db.insert(subcategories).values(data).returning();
    return subcategory;
  }

  async findById(id: string): Promise<Subcategory | null> {
    const result = await db.select().from(subcategories).where(eq(subcategories.id, id));
    return result[0] || null;
  }

  async findAll(categoryId?: string): Promise<Subcategory[]> {
    if (categoryId) {
      return db.select().from(subcategories).where(eq(subcategories.categoryId, categoryId));
    }
    return db.select().from(subcategories);
  }

  async update(id: string, data: Partial<NewSubcategory>): Promise<Subcategory | null> {
    const [subcategory] = await db
      .update(subcategories)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(subcategories.id, id))
      .returning();
    return subcategory || null;
  }

  async delete(id: string): Promise<boolean> {
    const [deleted] = await db
      .delete(subcategories)
      .where(eq(subcategories.id, id))
      .returning();
    return !!deleted;
  }
}
