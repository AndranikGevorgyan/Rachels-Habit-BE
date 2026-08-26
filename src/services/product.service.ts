/* eslint-disable @typescript-eslint/no-explicit-any */
import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import { CreateProductInput, GetProductsQueryInput } from '../dtos/product.dto';
import { Product, ProductWithCategories } from '../entities';
import { NotFoundError } from '../shared/errors/app-error';

export class ProductService {
  constructor(private readonly productRepository: IProductRepository) {}

  async getProducts(filters: GetProductsQueryInput): Promise<ProductWithCategories[]> {
    return this.productRepository.findAll(filters);
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    const { categoryNames, ...productData } = input;
    return this.productRepository.create(productData, categoryNames);
  }

  async getProductSuppliers(productId: string): Promise<any[]> {
    return this.productRepository.findSuppliersByProduct(productId);
  }

  async getAllSuppliersHistory(): Promise<any[]> {
    return this.productRepository.findAllSuppliersHistory();
  }

  async updateInventory(productId: string, stock: number): Promise<Product> {
    const product = await this.productRepository.updateStock(productId, stock);
    if (!product) {
      throw new NotFoundError(`Product with ID ${productId} not found`);
    }
    return product;
  }

  async reorderProducts(items: { id: string; position: number }[]): Promise<void> {
    await this.productRepository.bulkUpdatePositions(items);
  }
}
