import { Item, NewItem } from '../../entities/item.entity';

export interface IItemRepository {
  findAll(filters?: {
    search?: string;
    itemCode?: string;
    distributorCode?: string;
    sourceCode?: string;
    categoryId?: string;
    category?: string;
    subcategoryId?: string;
    distributorId?: string;
    sourceId?: string;
  }): Promise<Item[]>;
  findById(id: string): Promise<Item | null>;
  findByIdOrThrow(id: string): Promise<Item>;
  create(data: NewItem): Promise<Item>;
  update(id: string, data: Partial<Item>): Promise<Item | null>;
  delete(id: string): Promise<void>;
}
