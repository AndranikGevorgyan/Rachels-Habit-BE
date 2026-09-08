/* eslint-disable @typescript-eslint/no-explicit-any */
import { Product, NewProduct, ProductWithCategories } from '../../entities';

export interface IProductRepository {
  findAll(filters: {
    category?: string;
    type?: string;
    search?: string;
    isLive?: boolean;
    distributorId?: string;
    sourceId?: string;
  }): Promise<ProductWithCategories[]>;
  findById(id: string): Promise<ProductWithCategories | null>;
  create(product: NewProduct, categoryNames?: string[]): Promise<Product>;
  update(
    productId: string,
    updateData: Partial<Product>,
    categoryNames?: string[],
  ): Promise<Product | null>;
  findSuppliersByProduct(productId: string): Promise<any[]>;
  findAllSuppliersHistory(): Promise<any[]>;
  updateStock(productId: string, stock: number): Promise<Product | null>;
  bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void>;
}
