import { IItemRepository } from '../interfaces/repositories/item.repository.interface';
import { CreateItemInput, UpdateItemInput, GetItemsQueryInput } from '../dtos/item.dto';
import { Item, NewItem, categories, products } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import crypto from 'crypto';
import { db } from '../db/connection';
import { ilike, eq } from 'drizzle-orm';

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

    const rawWeight =
      input.merchandiseWeight ??
      input.merchandisingWeight ??
      input.merchandise_weight ??
      input.merchandising_weight ??
      input.merchendiseWeight ??
      input.merchendiseweight ??
      input.merchandiseweight ??
      input.merchendisingWeight ??
      input.merchendising_weight ??
      input.weight ??
      input.totalCaseWeight ??
      input.total_case_weight ??
      input.caseWeight ??
      input.case_weight ??
      input.totalWeight ??
      input.total_weight;

    const merchandiseWeight =
      rawWeight !== undefined && rawWeight !== null && String(rawWeight).trim() !== ''
        ? String(rawWeight).trim()
        : null;

    const effectiveBuyingPrice = input.buyingPrice ?? 0;
    const effectiveContents = input.contents ?? 1;

    const itemData: NewItem = {
      itemCode: `IT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      name: input.name,
      merchandisingName: input.merchandisingName ?? null,
      merchandiseWeight,
      description: input.description ?? null,
      preOrderInformation: input.preOrderInformation ?? null,
      categoryId,
      subcategoryId: input.subcategoryId ?? null,
      photos: input.photos ? this.normalizePhotos(input.photos) : undefined,
      buyingUnit: input.buyingUnit ?? null,
      buyingPrice: effectiveBuyingPrice,
      contents: effectiveContents,
      singleItemUnit: input.singleItemUnit ?? null,
      distributorId: input.distributorId,
      sourceId: input.sourceId ?? null,
      ...this.calculatePrices(effectiveBuyingPrice, effectiveContents),
    };

    return this.itemRepository.create(itemData);
  }

  async updateItem(itemId: string, input: UpdateItemInput): Promise<Item> {
    const existingItem = await this.itemRepository.findById(itemId);
    if (!existingItem) {
      throw new NotFoundError(`Item with ID ${itemId} not found`);
    }

    let categoryId: string | undefined;
    if (input.category) {
      categoryId = await this.getCategoryIdByName(input.category);
    }

    const weightValues = [
      input.merchandiseWeight,
      input.merchandisingWeight,
      input.merchandise_weight,
      input.merchandising_weight,
      input.merchendiseWeight,
      input.merchendiseweight,
      input.merchandiseweight,
      input.merchendisingWeight,
      input.merchendising_weight,
      input.weight,
      input.totalCaseWeight,
      input.total_case_weight,
      input.caseWeight,
      input.case_weight,
      input.totalWeight,
      input.total_weight,
    ];
    const hasWeight = weightValues.some((v) => v !== undefined);

    let merchandiseWeight: string | null | undefined = undefined;
    if (hasWeight) {
      const rawWeight = weightValues.find((v) => v !== undefined);
      merchandiseWeight =
        rawWeight !== undefined && rawWeight !== null && String(rawWeight).trim() !== ''
          ? String(rawWeight).trim()
          : null;
    }

    const itemData: Partial<Item> = {};
    if (input.name !== undefined) itemData.name = input.name;
    if (input.merchandisingName !== undefined) itemData.merchandisingName = input.merchandisingName;
    if (input.description !== undefined) itemData.description = input.description;
    if (input.preOrderInformation !== undefined)
      itemData.preOrderInformation = input.preOrderInformation;
    if (categoryId !== undefined) itemData.categoryId = categoryId;
    if (input.subcategoryId !== undefined) itemData.subcategoryId = input.subcategoryId;
    if (input.buyingUnit !== undefined) itemData.buyingUnit = input.buyingUnit;
    if (input.buyingPrice !== undefined) itemData.buyingPrice = input.buyingPrice;
    if (input.contents !== undefined) itemData.contents = input.contents;
    if (input.singleItemUnit !== undefined) itemData.singleItemUnit = input.singleItemUnit;
    if (input.distributorId !== undefined) itemData.distributorId = input.distributorId;
    if (input.sourceId !== undefined) itemData.sourceId = input.sourceId;
    if (input.photos !== undefined) itemData.photos = this.normalizePhotos(input.photos);
    if (hasWeight) itemData.merchandiseWeight = merchandiseWeight;

    if (input.buyingPrice !== undefined || input.contents !== undefined) {
      const effectiveBuyingPrice = input.buyingPrice ?? existingItem.buyingPrice;
      const effectiveContents = input.contents ?? existingItem.contents;
      Object.assign(itemData, this.calculatePrices(effectiveBuyingPrice, effectiveContents));
    }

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

    // Also archive and hide any products linked to this item
    await db
      .update(products)
      .set({ isArchived: true, isLive: false, updatedAt: new Date() })
      .where(eq(products.itemId, itemId));
  }
}
