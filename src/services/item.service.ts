import { IItemRepository } from '../interfaces/repositories/item.repository.interface';
import { CreateItemInput, UpdateItemInput, GetItemsQueryInput } from '../dtos/item.dto';
import { Item, NewItem } from '../entities';
import { NotFoundError } from '../shared/errors/app-error';
import crypto from 'crypto';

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

  private calculatePrices(itemData: Partial<Item>) {
    if (itemData.buyingPrice !== undefined && itemData.contents !== undefined) {
      if (itemData.contents > 0) {
        itemData.costPerUnit = Math.round(itemData.buyingPrice / itemData.contents);
      } else {
        itemData.costPerUnit = itemData.buyingPrice;
      }
    }
  }

  async createItem(input: CreateItemInput): Promise<Item> {
    const itemData: Partial<Item> = { ...input };
    this.calculatePrices(itemData);
    itemData.itemCode = `IT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    return this.itemRepository.create(itemData as NewItem);
  }

  async updateItem(itemId: string, input: UpdateItemInput): Promise<Item> {
    const itemData: Partial<Item> = { ...input };
    this.calculatePrices(itemData);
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
