import { Subcategory, NewSubcategory } from '../../entities/subcategory.entity';

export interface ISubcategoryRepository {
  create(data: NewSubcategory): Promise<Subcategory>;
  findById(id: string): Promise<Subcategory | null>;
  findAll(categoryId?: string): Promise<Subcategory[]>;
  update(id: string, data: Partial<NewSubcategory>): Promise<Subcategory | null>;
  delete(id: string): Promise<boolean>;
  bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void>;
}
