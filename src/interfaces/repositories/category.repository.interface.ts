import { Category } from '../../entities';

export interface CategoryWithProducts {
  id: string;
  name: string;
  position: number;
  createdAt: Date;
  updatedAt: Date;
  products: {
    id: string;
    name: string;
    isLive: boolean;
    merchandiseWeight: string;
  }[];
}

export interface ICategoryRepository {
  findAll(): Promise<CategoryWithProducts[]>;
  create(name: string, position?: number): Promise<Category>;
  update(id: string, data: string | { name?: string; position?: number }): Promise<Category | null>;
  delete(id: string): Promise<void>;
  bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void>;
}
