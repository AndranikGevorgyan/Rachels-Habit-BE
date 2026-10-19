import { Product, NewProduct } from '../../entities';

export interface IProductRepository {
  findAll(filters: {
    search?: string;
    itemCode?: string;
    productId?: string;
    distributorCode?: string;
    sourceCode?: string;
    isLive?: boolean;
    category?: string;
    type?: string;
    distributorId?: string;
    sourceId?: string;
  }): Promise<Record<string, unknown>[]>;
  findById(id: string): Promise<Record<string, unknown> | null>;
  findByIds(ids: string[]): Promise<Product[]>;
  findByIdOrThrow(id: string): Promise<Product>;
  create(product: NewProduct): Promise<Product>;
  update(productId: string, updateData: Partial<Product>): Promise<Product | null>;
  bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void>;
  delete(id: string): Promise<void>;
}
