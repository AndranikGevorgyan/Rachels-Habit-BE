import { ICategoryRepository } from '../interfaces/repositories/category.repository.interface';
import { Category } from '../entities';
import { BadRequestError } from '../shared/errors/app-error';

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

  async reorderCategories(items: { id: string; position: number }[]): Promise<void> {
    await this.categoryRepository.bulkUpdatePositions(items);
  }

  async deleteCategory(id: string) {
    try {
      await this.categoryRepository.delete(id);
    } catch (error: unknown) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((error as any).code === '23503') {
        throw new BadRequestError(
          'There are already items or subcategories assigned to this category. Please update them first before deleting.',
        );
      }
      throw error;
    }
  }
}
