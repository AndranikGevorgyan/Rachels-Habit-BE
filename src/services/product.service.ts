import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import { CreateProductInput, GetProductsQueryInput, UpdateProductInput } from '../dtos/product.dto';
import { Product } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import crypto from 'crypto';

export class ProductService {
  constructor(private readonly productRepository: IProductRepository) {}

  async getProducts(filters: GetProductsQueryInput): Promise<Record<string, unknown>[]> {
    return this.productRepository.findAll(filters);
  }

  async getProductById(id: string): Promise<Product> {
    const product = await this.productRepository.findById(id);
    if (!product) {
      throw new NotFoundError(`Product with ID ${id} not found`);
    }
    return product as unknown as Product;
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    // Generate a collision-resistant alphanumeric short-ID (6 chars)
    const shortId = crypto.randomBytes(4).toString('hex').toUpperCase();
    const productId = `PR-${shortId}`;
    const newProduct = {
      ...input,
      productId,
    };
    return this.productRepository.create(newProduct);
  }

  async updateProduct(productId: string, input: UpdateProductInput): Promise<Product> {
    const updated = await this.productRepository.update(productId, input);
    if (!updated) {
      throw new NotFoundError(`Product with ID ${productId} not found`);
    }
    return updated;
  }

  async reorderProducts(items: { id: string; position: number }[]): Promise<void> {
    await this.productRepository.bulkUpdatePositions(items);
  }

  async deleteProduct(id: string): Promise<void> {
    const product = await this.productRepository.findById(id);
    if (!product) {
      throw new NotFoundError(`Product with ID ${id} not found`);
    }
    try {
      await this.productRepository.delete(id);
    } catch (error: unknown) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((error as any).code === '23503') {
        throw new BadRequestError(
          'Cannot delete product because it is currently assigned to one or more orders.',
        );
      }
      throw error;
    }
  }
}
