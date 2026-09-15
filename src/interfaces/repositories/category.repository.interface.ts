import { Category } from '../../entities';

export interface CategoryWithProducts {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  products: { id: string; name: string; isLive: boolean }[];
}

export interface ICategoryRepository {
  findAll(): Promise<CategoryWithProducts[]>;
  create(name: string): Promise<Category>;
  update(id: string, name: string): Promise<Category | null>;
  delete(id: string): Promise<void>;
}
