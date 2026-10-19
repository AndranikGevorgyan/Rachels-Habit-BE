import { ISubcategoryRepository } from '../interfaces/repositories/subcategory.repository.interface';
import { CreateSubcategoryDto, UpdateSubcategoryDto } from '../dtos/subcategory.dto';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { items } from '../entities';
import { db } from '../db/connection';
import { and, eq } from 'drizzle-orm';

export class SubcategoryService {
  constructor(private subcategoryRepository: ISubcategoryRepository) {}

  async createSubcategory(data: CreateSubcategoryDto) {
    return this.subcategoryRepository.create({
      name: data.name,
      categoryId: data.categoryId,
      position: data.position,
    });
  }

  async getSubcategories(categoryId?: string) {
    return this.subcategoryRepository.findAll(categoryId);
  }

  async updateSubcategory(id: string, data: UpdateSubcategoryDto) {
    const existing = await this.subcategoryRepository.findById(id);
    if (!existing) {
      throw new NotFoundError('Subcategory not found');
    }
    return this.subcategoryRepository.update(id, data);
  }

  async reorderSubcategories(itemsToReorder: { id: string; position: number }[]): Promise<void> {
    await this.subcategoryRepository.bulkUpdatePositions(itemsToReorder);
  }

  async deleteSubcategory(id: string) {
    const existing = await this.subcategoryRepository.findById(id);
    if (!existing) {
      throw new NotFoundError('Subcategory not found');
    }

    // 1. Check if there are active (non-archived) items assigned to this subcategory
    const [activeItem] = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.subcategoryId, id), eq(items.isArchived, false)))
      .limit(1);

    if (activeItem) {
      throw new BadRequestError(
        'Cannot delete subcategory because active items are assigned to it. Please archive or reassign active items first.',
      );
    }

    // 2. Unlink any archived items from this subcategory
    await db.update(items).set({ subcategoryId: null }).where(eq(items.subcategoryId, id));

    // 3. Delete the subcategory
    await this.subcategoryRepository.delete(id);
    return true;
  }
}
