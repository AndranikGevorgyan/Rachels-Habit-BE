/* eslint-disable @typescript-eslint/no-explicit-any */
import { Product, NewProduct, ProductWithCategories } from '../../entities';

export interface IProductRepository {
  findAll(filters: {
    category?: string;
    type?: string;
    search?: string;
    isLive?: boolean;
  }): Promise<ProductWithCategories[]>;
  create(product: NewProduct, categoryNames?: string[]): Promise<Product>;
  findSuppliersByProduct(productId: string): Promise<any[]>;
  findAllSuppliersHistory(): Promise<any[]>;
  updateStock(productId: string, stock: number): Promise<Product | null>;
  bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void>;
}
