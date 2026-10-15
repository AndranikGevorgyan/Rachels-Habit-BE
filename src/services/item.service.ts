import { IItemRepository } from '../interfaces/repositories/item.repository.interface';
import { CreateItemInput, UpdateItemInput, GetItemsQueryInput } from '../dtos/item.dto';
import { Item, NewItem, categories } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import crypto from 'crypto';
import { db } from '../db/connection';
import { ilike } from 'drizzle-orm';

export class ItemService {
  constructor(private readonly itemRepository: IItemRepository) {}

  async getItems(filters: GetItemsQueryInput): Promise<Item[]> {
    return this.itemRepository.findAll(filters);
  }

  async getItemById(id: string): Promise<Item> {
    const item = await this.itemRepository.findById(id);
    if (!item) {
      throw new NotFoundError(`Item with ID ${id} not found`);
    }
    return item;
  }

  private calculatePrices(buyingPrice?: number, contents?: number): { costPerUnit?: number } {
    if (buyingPrice !== undefined && contents !== undefined) {
      if (contents > 0) {
        return { costPerUnit: Math.round(buyingPrice / contents) };
      } else {
        return { costPerUnit: buyingPrice };
      }
    }
    return {};
  }

  private async getCategoryIdByName(name: string): Promise<string> {
    const category = await db.query.categories.findFirst({
      where: ilike(categories.name, name),
    });
    if (!category) {
      throw new BadRequestError(`Category '${name}' not found`);
    }
    return category.id;
  }

  private normalizePhotos(
    photos?: { url: string; isPrimary?: boolean }[],
  ): { url: string; isPrimary: boolean }[] | undefined {
    if (!photos || photos.length === 0) {
      return photos as { url: string; isPrimary: boolean }[] | undefined;
    }

    const sliced = photos.slice(0, 3);
    const primaryIdx = sliced.findIndex((p) => p.isPrimary);

    if (primaryIdx === -1) {
      // Default first photo as primary if none specified
      return sliced.map((p, idx) => ({ url: p.url, isPrimary: idx === 0 }));
    }

    // Ensure only the selected photo is primary
    return sliced.map((p, idx) => ({ url: p.url, isPrimary: idx === primaryIdx }));
  }

  async createItem(input: CreateItemInput): Promise<Item> {
    const categoryId = await this.getCategoryIdByName(input.category);

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { category, ...restInput } = input;
    const merchandiseWeight = restInput.merchandiseWeight ?? restInput.merchandisingWeight;

    const itemData: Partial<Item> = {
      ...restInput,
      ...(merchandiseWeight !== undefined ? { merchandiseWeight } : {}),
      ...(restInput.photos !== undefined ? { photos: this.normalizePhotos(restInput.photos) } : {}),
      categoryId,
      ...this.calculatePrices(input.buyingPrice, input.contents),
    };
    itemData.itemCode = `IT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    return this.itemRepository.create(itemData as NewItem);
  }

  async updateItem(itemId: string, input: UpdateItemInput): Promise<Item> {
    let categoryId: string | undefined;
    if (input.category) {
      categoryId = await this.getCategoryIdByName(input.category);
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { category, ...restInput } = input;
    const merchandiseWeight = restInput.merchandiseWeight ?? restInput.merchandisingWeight;

    const itemData: Partial<Item> = {
      ...restInput,
      ...(merchandiseWeight !== undefined ? { merchandiseWeight } : {}),
      ...(restInput.photos !== undefined ? { photos: this.normalizePhotos(restInput.photos) } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...this.calculatePrices(input.buyingPrice, input.contents),
    };
    const updated = await this.itemRepository.update(itemId, itemData);
    if (!updated) {
      throw new NotFoundError(`Item with ID ${itemId} not found`);
    }
    return updated;
  }

  async deleteItem(itemId: string): Promise<void> {
    const item = await this.itemRepository.findById(itemId);
    if (!item) {
      throw new NotFoundError(`Item with ID ${itemId} not found`);
    }
    await this.itemRepository.delete(itemId);
  }
}
