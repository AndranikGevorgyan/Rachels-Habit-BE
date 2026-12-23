import { IProductRepository } from '../interfaces/repositories/product.repository.interface';
import { CreateProductInput, GetProductsQueryInput, UpdateProductInput } from '../dtos/product.dto';
import { Product, ProductSaleMode } from '../entities';
import { NotFoundError } from '../shared/errors/app-error';
import crypto from 'crypto';
import { ProductAvailabilityService } from './product_availability.service';

export class ProductService {
  constructor(
    private readonly productRepository: IProductRepository,
    private readonly availabilityService?: ProductAvailabilityService,
  ) {}

  async getProducts(filters: GetProductsQueryInput): Promise<Record<string, unknown>[]> {
    const rows = await this.productRepository.findAll(filters);
    if (!this.availabilityService || rows.length === 0) {
      return rows;
    }

    const globalLimit = await this.availabilityService.isInventoryLimitEnabled();
    const itemIds = rows
      .map((r) => (r.itemId as string | undefined) || (r.item as { id?: string } | null)?.id)
      .filter((id): id is string => Boolean(id));
    const stockMap = await this.availabilityService.getAvailableStockByItemIds(itemIds);

    return rows.map((r) => {
      const itemId = (r.itemId as string | undefined) || (r.item as { id?: string } | null)?.id;
      const availableQuantity = itemId ? stockMap.get(itemId) || 0 : 0;
      return {
        ...r,
        availableQuantity,
        limitOrderQuantityToAvailableInventory: globalLimit || r.saleMode === 'limit_to_inventory',
      };
    });
  }

  async getProductById(id: string): Promise<Product> {
    const product = await this.productRepository.findById(id);
    if (!product) {
      throw new NotFoundError(`Product with ID ${id} not found`);
    }
    if (this.availabilityService) {
      const globalLimit = await this.availabilityService.isInventoryLimitEnabled();
      const itemId = product.itemId as string | undefined;
      const stockMap = itemId
        ? await this.availabilityService.getAvailableStockByItemIds([itemId])
        : new Map<string, number>();
      return {
        ...product,
        availableQuantity: itemId ? stockMap.get(itemId) || 0 : 0,
        limitOrderQuantityToAvailableInventory:
          globalLimit || product.saleMode === 'limit_to_inventory',
      } as unknown as Product;
    }
    return product as unknown as Product;
  }

  private async resolveSaleState(params: {
    inputSaleMode?: ProductSaleMode;
    inputIsLive?: boolean;
    existingSaleMode?: ProductSaleMode;
    existingIsLive?: boolean;
    itemId: string;
  }): Promise<{ isLive: boolean; saleMode: ProductSaleMode }> {
    const { inputSaleMode, inputIsLive, existingSaleMode, existingIsLive, itemId } = params;

    let saleMode: ProductSaleMode;
    let isLive: boolean;

    if (inputSaleMode !== undefined) {
      saleMode = inputSaleMode;
      if (saleMode === 'off_sale' || saleMode === 'remove_from_orders') {
        isLive = false;
      } else if (saleMode === 'on_sale') {
        isLive = true;
      } else {
        // limit_to_inventory: live only when stock > 0
        const stockMap = this.availabilityService
          ? await this.availabilityService.getAvailableStockByItemIds([itemId])
          : new Map<string, number>();
        isLive = (stockMap.get(itemId) || 0) > 0;
      }
    } else if (inputIsLive !== undefined) {
      isLive = inputIsLive;
      saleMode = inputIsLive
        ? existingSaleMode === 'limit_to_inventory'
          ? 'limit_to_inventory'
          : 'on_sale'
        : 'off_sale';
    } else {
      isLive = existingIsLive ?? false;
      saleMode = existingSaleMode ?? (isLive ? 'on_sale' : 'off_sale');
    }

    return { isLive, saleMode };
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    // Generate a collision-resistant alphanumeric short-ID (6 chars)
    const shortId = crypto.randomBytes(4).toString('hex').toUpperCase();
    const productId = `PR-${shortId}`;
    const { isLive, saleMode } = await this.resolveSaleState({
      inputSaleMode: input.saleMode,
      inputIsLive: input.isLive,
      itemId: input.itemId,
    });
    const newProduct = {
      ...input,
      isLive,
      saleMode,
      productId,
    };
    return this.productRepository.create(newProduct as unknown as Product);
  }

  async updateProduct(productId: string, input: UpdateProductInput): Promise<Product> {
    const existing = await this.productRepository.findById(productId);
    if (!existing) {
      throw new NotFoundError(`Product with ID ${productId} not found`);
    }

    const existingIsLive = Boolean(existing.isLive);
    const existingSaleMode =
      (existing.saleMode as ProductSaleMode) || (existingIsLive ? 'on_sale' : 'off_sale');
    const targetItemId = (input.itemId || existing.itemId) as string;

    const { isLive, saleMode } = await this.resolveSaleState({
      inputSaleMode: input.saleMode,
      inputIsLive: input.isLive,
      existingSaleMode,
      existingIsLive,
      itemId: targetItemId,
    });

    const updated = await this.productRepository.update(productId, {
      ...(input as unknown as Partial<Product>),
      isLive,
      saleMode,
    });
    if (!updated) {
      throw new NotFoundError(`Product with ID ${productId} not found`);
    }

    if (this.availabilityService) {
      if (saleMode === 'remove_from_orders') {
        await this.availabilityService.handleProductDisabled([productId], {
          removeFromOpenOrders: true,
        });
      } else if (!isLive && saleMode === 'limit_to_inventory') {
        await this.availabilityService.syncItemStockAvailability([targetItemId]);
      } else if (!isLive || saleMode === 'off_sale') {
        await this.availabilityService.handleProductDisabled([productId]);
      } else if (saleMode === 'limit_to_inventory') {
        await this.availabilityService.syncItemStockAvailability([targetItemId]);
      }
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
    await this.productRepository.delete(id);

    if (this.availabilityService) {
      await this.availabilityService.handleProductDisabled([id]);
    }
  }
}
