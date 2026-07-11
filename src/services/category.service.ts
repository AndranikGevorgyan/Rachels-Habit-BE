import { CategoryRepository } from '../repositories/category.repository';

export class CategoryService {
  constructor(private readonly categoryRepository: CategoryRepository) {}

  async getCategories() {
    return this.categoryRepository.findAll();
  }

  async createCategory(data: { name: string }) {
    return this.categoryRepository.create(data.name);
  }
}
