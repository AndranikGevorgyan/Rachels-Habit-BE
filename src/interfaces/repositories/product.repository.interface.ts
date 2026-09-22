import { Product, NewProduct } from '../../entities';

export interface IProductRepository {
  findAll(filters: {
    search?: string;
    isLive?: boolean;
    category?: string;
    type?: string;
    distributorId?: string;
    sourceId?: string;
  }): Promise<any[]>;
  findById(id: string): Promise<any | null>;
  findByIds(ids: string[]): Promise<Product[]>;
  findByIdOrThrow(id: string): Promise<Product>;
  create(product: NewProduct): Promise<Product>;
  update(productId: string, updateData: Partial<Product>): Promise<Product | null>;
  bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void>;
  delete(id: string): Promise<void>;
}
