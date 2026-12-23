import { db, Transaction } from '../db/connection';
import {
  carts,
  cartItems,
  Cart,
  CartItem,
  CartUnavailableReason,
  products,
  items,
} from '../entities';
import { eq, and, inArray } from 'drizzle-orm';
import {
  ICartRepository,
  CartItemWithProductRow,
  ActiveCartItemMatch,
} from '../interfaces/repositories/cart.repository.interface';

export class CartRepository implements ICartRepository {
  async ensureCart(userId: string, tx?: Transaction): Promise<Cart> {
    const exec = tx || db;
    const [existing] = await exec.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (existing) return existing;

    const [created] = await exec.insert(carts).values({ userId }).onConflictDoNothing().returning();
    if (created) return created;

    const [refetched] = await exec.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    return refetched;
  }

  async findCartItemsWithProducts(cartId: string): Promise<CartItemWithProductRow[]> {
    return db
      .select({
        cartItem: cartItems,
        product: {
          id: products.id,
          productId: products.productId,
          itemId: products.itemId,
          merchandisingName: products.merchandisingName,
          sellingPrice: products.sellingPrice,
          isLive: products.isLive,
          isArchived: products.isArchived,
          saleMode: products.saleMode,
        },
        item: {
          id: items.id,
          merchandiseWeight: items.merchandiseWeight,
          photos: items.photos,
          singleItemUnit: items.singleItemUnit,
          buyingUnit: items.buyingUnit,
          costPerUnit: items.costPerUnit,
        },
      })
      .from(cartItems)
      .leftJoin(products, eq(cartItems.productId, products.id))
      .leftJoin(items, eq(products.itemId, items.id))
      .where(eq(cartItems.cartId, cartId));
  }

  async findCartItem(cartId: string, productId: string): Promise<CartItem | null> {
    const [row] = await db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)))
      .limit(1);
    return row || null;
  }

  async upsertActiveItem(
    cartId: string,
    input: {
      productId: string;
      quantity: number;
      frequency: 'one_time' | 'weekly';
      preOrderInformation: string | null;
    },
    existingId?: string,
  ): Promise<void> {
    const now = new Date();
    if (existingId) {
      await db
        .update(cartItems)
        .set({
          quantity: input.quantity,
          frequency: input.frequency,
          preOrderInformation: input.preOrderInformation,
          status: 'active',
          unavailableReason: null,
          unavailableMessage: null,
          removedAt: null,
          updatedAt: now,
        })
        .where(eq(cartItems.id, existingId));
      return;
    }

    await db.insert(cartItems).values({
      cartId,
      productId: input.productId,
      quantity: input.quantity,
      frequency: input.frequency,
      preOrderInformation: input.preOrderInformation,
      status: 'active',
    });
  }

  async updateCartItem(
    cartItemId: string,
    data: Partial<Omit<CartItem, 'id' | 'cartId' | 'productId' | 'createdAt'>>,
  ): Promise<void> {
    await db
      .update(cartItems)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(cartItems.id, cartItemId));
  }

  async deleteCartItemById(cartItemId: string): Promise<void> {
    await db.delete(cartItems).where(eq(cartItems.id, cartItemId));
  }

  async deleteCartItemByProduct(cartId: string, productId: string): Promise<void> {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)));
  }

  async deleteUnavailableItems(cartId: string, productId?: string): Promise<void> {
    const conditions = [eq(cartItems.cartId, cartId), eq(cartItems.status, 'unavailable')];
    if (productId) {
      conditions.push(eq(cartItems.productId, productId));
    }
    await db.delete(cartItems).where(and(...conditions));
  }

  async clearCart(userId: string, tx?: Transaction): Promise<void> {
    const exec = tx || db;
    const [cart] = await exec.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) return;
    await exec.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  }

  async clearProductsFromCart(
    userId: string,
    productIds: string[],
    tx?: Transaction,
  ): Promise<void> {
    if (productIds.length === 0) return;
    const exec = tx || db;
    const [cart] = await exec.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) return;
    await exec
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), inArray(cartItems.productId, productIds)));
  }

  async findActiveCartMatchesByProductIds(productIds: string[]): Promise<ActiveCartItemMatch[]> {
    if (productIds.length === 0) return [];
    return db
      .select({
        cartItemId: cartItems.id,
        productId: cartItems.productId,
        userId: carts.userId,
        productName: products.merchandisingName,
      })
      .from(cartItems)
      .innerJoin(carts, eq(cartItems.cartId, carts.id))
      .innerJoin(products, eq(cartItems.productId, products.id))
      .where(and(inArray(cartItems.productId, productIds), eq(cartItems.status, 'active')));
  }

  async markCartItemsUnavailable(
    cartItemIds: string[],
    reason: CartUnavailableReason,
    message: string,
    now: Date,
  ): Promise<void> {
    if (cartItemIds.length === 0) return;
    await db
      .update(cartItems)
      .set({
        status: 'unavailable',
        unavailableReason: reason,
        unavailableMessage: message,
        removedAt: now,
        updatedAt: now,
      })
      .where(inArray(cartItems.id, cartItemIds));
  }

  async findDistinctActiveItemIds(): Promise<string[]> {
    const rows = await db
      .selectDistinct({ itemId: products.itemId })
      .from(cartItems)
      .innerJoin(products, eq(cartItems.productId, products.id))
      .where(eq(cartItems.status, 'active'));
    return rows.map((r) => r.itemId).filter(Boolean);
  }
}
