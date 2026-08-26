import { Category } from '../../entities';

export interface CategoryWithProducts {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  products: unknown[];
}

export interface ICategoryRepository {
  findAll(): Promise<CategoryWithProducts[]>;
  create(name: string): Promise<Category>;
}
