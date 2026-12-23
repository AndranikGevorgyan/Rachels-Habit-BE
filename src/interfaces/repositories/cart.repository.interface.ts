import { Transaction } from '../../db/connection';
import { Cart, CartItem, CartUnavailableReason } from '../../entities';

export interface CartItemWithProductRow {
  cartItem: CartItem;
  product: {
    id: string;
    productId: string;
    itemId: string;
    merchandisingName: string;
    sellingPrice: number;
    isLive: boolean;
    isArchived: boolean;
    saleMode: string;
  } | null;
  item: {
    id: string;
    merchandiseWeight: string | null;
    photos: unknown;
    singleItemUnit: string | null;
    buyingUnit: string | null;
    costPerUnit: number;
  } | null;
}

export interface ActiveCartItemMatch {
  cartItemId: string;
  productId: string;
  userId: string;
  productName: string;
}

export interface ICartRepository {
  ensureCart(userId: string, tx?: Transaction): Promise<Cart>;
  findCartItemsWithProducts(cartId: string): Promise<CartItemWithProductRow[]>;
  findCartItem(cartId: string, productId: string): Promise<CartItem | null>;
  upsertActiveItem(
    cartId: string,
    input: {
      productId: string;
      quantity: number;
      frequency: 'one_time' | 'weekly';
      preOrderInformation: string | null;
    },
    existingId?: string,
  ): Promise<void>;
  updateCartItem(
    cartItemId: string,
    data: Partial<Omit<CartItem, 'id' | 'cartId' | 'productId' | 'createdAt'>>,
  ): Promise<void>;
  deleteCartItemById(cartItemId: string): Promise<void>;
  deleteCartItemByProduct(cartId: string, productId: string): Promise<void>;
  deleteUnavailableItems(cartId: string, productId?: string): Promise<void>;
  clearCart(userId: string, tx?: Transaction): Promise<void>;
  clearProductsFromCart(userId: string, productIds: string[], tx?: Transaction): Promise<void>;
  findActiveCartMatchesByProductIds(productIds: string[]): Promise<ActiveCartItemMatch[]>;
  markCartItemsUnavailable(
    cartItemIds: string[],
    reason: CartUnavailableReason,
    message: string,
    now: Date,
  ): Promise<void>;
  findDistinctActiveItemIds(): Promise<string[]>;
}
