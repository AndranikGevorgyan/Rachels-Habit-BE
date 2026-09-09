/* eslint-disable @typescript-eslint/no-explicit-any */
import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import { CreateProductInput, GetProductsQueryInput, UpdateProductInput } from '../dtos/product.dto';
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

  private calculatePrices(productData: CreateProductInput | UpdateProductInput) {
    const isMode1 = productData.buyingUnit?.toLowerCase() === 'unit';
    const isMode2 = productData.buyingUnit?.toLowerCase() === 'case';

    if (productData.buyingPrice) {
      if (isMode1 && productData.weightPerPieceOz) {
        // Mode 1
        // buyingPrice acts as Cost Per lb
        const costPerPiece = (productData.weightPerPieceOz / 16) * productData.buyingPrice;
        productData.costPerUnit = Math.round(costPerPiece);
      } else if (isMode2) {
        // Mode 2
        // buyingPrice acts as Cost Per Case
        let numberOfUnits = productData.unitsPerCase; // Scenario 2

        if (!numberOfUnits && productData.lbsPerCase && productData.weightPerPieceOz) {
          // Scenario 1: calculate number of units based on weight
          numberOfUnits = (productData.lbsPerCase * 16) / productData.weightPerPieceOz;
        }

        if (numberOfUnits && numberOfUnits > 0) {
          productData.costPerUnit = Math.round(productData.buyingPrice / numberOfUnits);
        }
      } else if (productData.contents) {
        // Fallback for existing tests/data using the old 'contents' string field
        const contentsNum = parseFloat(productData.contents);
        if (contentsNum > 0) {
          productData.costPerUnit = Math.round(productData.buyingPrice / contentsNum);
        }
      }

      // Calculate suggested price
      if (productData.costPerUnit) {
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

  async updateProduct(productId: string, input: UpdateProductInput): Promise<Product> {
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
