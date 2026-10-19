import { ICategoryRepository } from '../interfaces/repositories/category.repository.interface';
import { Category, items, subcategories } from '../entities';
import { BadRequestError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { and, eq, inArray } from 'drizzle-orm';

export class CategoryService {
  constructor(private readonly categoryRepository: ICategoryRepository) {}

  async getCategories() {
    return this.categoryRepository.findAll();
  }

  async createCategory(data: { name: string; position?: number }): Promise<Category> {
    return this.categoryRepository.create(data.name, data.position);
  }

  async updateCategory(
    id: string,
    data: { name?: string; position?: number },
  ): Promise<Category | null> {
    if (!data || (data.name === undefined && data.position === undefined)) {
      throw new BadRequestError('No update data provided');
    }
    const updated = await this.categoryRepository.update(id, data);
    return updated;
  }

  async reorderCategories(itemsToReorder: { id: string; position: number }[]): Promise<void> {
    await this.categoryRepository.bulkUpdatePositions(itemsToReorder);
  }

  async deleteCategory(id: string) {
    // 1. Check if there are active (non-archived) items directly in this category
    const [activeItem] = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.categoryId, id), eq(items.isArchived, false)))
      .limit(1);

    if (activeItem) {
      throw new BadRequestError(
        'Cannot delete category because active items are assigned to it. Please archive or reassign active items first.',
      );
    }

    // 2. Check if there are active (non-archived) items in any subcategory of this category
    const [activeSubItem] = await db
      .select({ id: items.id })
      .from(items)
      .innerJoin(subcategories, eq(items.subcategoryId, subcategories.id))
      .where(and(eq(subcategories.categoryId, id), eq(items.isArchived, false)))
      .limit(1);

    if (activeSubItem) {
      throw new BadRequestError(
        'Cannot delete category because active items are assigned to its subcategories. Please archive or reassign active items first.',
      );
    }

    // 3. For any archived items linked to subcategories of this category, unlink subcategoryId
    const subcats = await db
      .select({ id: subcategories.id })
      .from(subcategories)
      .where(eq(subcategories.categoryId, id));

    if (subcats.length > 0) {
      const subcatIds = subcats.map((s) => s.id);
      await db
        .update(items)
        .set({ subcategoryId: null })
        .where(inArray(items.subcategoryId, subcatIds));
      await db.delete(subcategories).where(eq(subcategories.categoryId, id));
    }

    // 4. For any archived items linked to this category, unlink categoryId
    await db.update(items).set({ categoryId: null }).where(eq(items.categoryId, id));

    // 5. Delete the category
    await this.categoryRepository.delete(id);
  }
}
