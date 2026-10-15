import { ISubcategoryRepository } from '../interfaces/repositories/subcategory.repository.interface';
import { CreateSubcategoryDto, UpdateSubcategoryDto } from '../dtos/subcategory.dto';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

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

  async reorderSubcategories(items: { id: string; position: number }[]): Promise<void> {
    await this.subcategoryRepository.bulkUpdatePositions(items);
  }

  async deleteSubcategory(id: string) {
    const existing = await this.subcategoryRepository.findById(id);
    if (!existing) {
      throw new NotFoundError('Subcategory not found');
    }
    try {
      await this.subcategoryRepository.delete(id);
    } catch (error: unknown) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((error as any).code === '23503') {
        throw new BadRequestError(
          "There are already items assigned to this subcategory. Please update the items' subcategories first before deleting.",
        );
      }
      throw error;
    }
    return true;
  }
}
