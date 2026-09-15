import { ICategoryRepository } from '../interfaces/repositories/category.repository.interface';
import { Category } from '../entities';
import { BadRequestError } from '../shared/errors/app-error';

export class CategoryService {
  constructor(private readonly categoryRepository: ICategoryRepository) {}

  async getCategories() {
    return this.categoryRepository.findAll();
  }

  async createCategory(data: { name: string }): Promise<Category> {
    return this.categoryRepository.create(data.name);
  }

  async updateCategory(id: string, data: { name?: string }): Promise<Category | null> {
    if (!data || !data.name) {
      throw new BadRequestError('No update data provided');
    }
    const updated = await this.categoryRepository.update(id, data.name);
    return updated;
  }

  async deleteCategory(id: string) {
    // Ideally we should check if products belong to this category before deleting.
    // Assuming cascading deletes or foreign key constraints handle it for now.
    await this.categoryRepository.delete(id);
  }
}
