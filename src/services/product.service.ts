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

  async getProductById(id: string): Promise<ProductWithCategories> {
    const product = await this.productRepository.findById(id);
    if (!product) {
      throw new NotFoundError(`Product with ID ${id} not found`);
    }
    return product;
  }

  private calculatePrices(productData: any) {
    if (productData.buyingPrice && productData.contents) {
      const contentsNum = parseFloat(productData.contents);
      if (contentsNum > 0) {
        productData.costPerUnit = Math.round(productData.buyingPrice / contentsNum);
        productData.marginSugPrice = Math.round(productData.costPerUnit / 0.6);
      }
    }

    if (productData.sellingPrice && productData.costPerUnit) {
      const sp = productData.sellingPrice;
      const cpu = productData.costPerUnit;
      if (sp > 0) {
        const margin = ((sp - cpu) / sp) * 100;
        productData.finalMargin = margin.toFixed(2) + '%';
      }
    }
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    const { categoryNames, ...productData } = input;
    this.calculatePrices(productData);
    return this.productRepository.create(productData, categoryNames);
  }

  async updateProduct(productId: string, input: any): Promise<Product> {
    const { categoryNames, ...productData } = input;
    this.calculatePrices(productData);
    const updated = await this.productRepository.update(productId, productData, categoryNames);
    if (!updated) {
      throw new NotFoundError(`Product with ID ${productId} not found`);
    }
    return updated;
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
