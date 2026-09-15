import { ICategoryRepository } from '../interfaces/repositories/category.repository.interface';
import { NotFoundError } from '../shared/errors/app-error';

export class CategoryService {
  constructor(private readonly categoryRepository: ICategoryRepository) {}

  async getCategories() {
    return this.categoryRepository.findAll();
  }

  async createCategory(data: { name: string }) {
    return this.categoryRepository.create(data.name);
  }

  async updateCategory(id: string, data: { name?: string }) {
    if (data.name) {
      const updated = await this.categoryRepository.update(id, data.name);
      if (!updated) {
        throw new NotFoundError(`Category with ID ${id} not found`);
      }
      return updated;
    }
    // If no data to update, just return the existing one if needed, or throw error
    throw new NotFoundError(`Category with ID ${id} not found`);
  }

  async deleteCategory(id: string) {
    // Ideally we should check if products belong to this category before deleting.
    // Assuming cascading deletes or foreign key constraints handle it for now.
    await this.categoryRepository.delete(id);
  }
}
