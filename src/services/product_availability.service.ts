import { db, Transaction } from '../db/connection';
import {
  CartUnavailableReason,
  products,
  items,
  inventory,
  orders,
  orderItems,
  orderUsers,
  roles,
  OrderUnavailableItem,
} from '../entities';
import { eq, and, inArray, gt, sql } from 'drizzle-orm';
import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { ICartRepository } from '../interfaces/repositories/cart.repository.interface';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { ScheduledNotificationService } from './scheduled_notification.service';
import { StripeService } from './stripe.service';
import { calculateStandardTaxCents } from '../helpers/order.helper';
import { logger } from '../shared/logger';

export const LIMIT_ORDER_QUANTITY_SETTING_KEY = 'limit_order_quantity_to_available_inventory';

export const UNAVAILABLE_MESSAGES = {
  product_disabled: 'This item is no longer available.',
  out_of_stock: 'This item is currently out of stock.',
} as const;

export const PUSH_NOTIFICATION_COPY = {
  product_disabled: {
    title: 'Product No Longer Available',
    body: 'An item in your cart is no longer available and has been removed from your order. Please review your cart.',
  },
  out_of_stock: {
    title: 'Product Out of Stock',
    body: 'An item in your cart is currently out of stock. Please review your cart and select an alternative product.',
  },
} as const;

export interface ProductAvailabilityInfo {
  productId: string;
  itemId: string | null;
  name: string;
  merchandisingName: string | null;
  sellingPrice: number;
  costPerUnit: number;
  isLive: boolean;
  isArchived: boolean;
  saleMode: string;
  limitToInventory: boolean;
  availableQuantity: number;
  isAvailable: boolean;
  reason: CartUnavailableReason | null;
  message: string | null;
}

export class ProductAvailabilityService {
  constructor(
    private readonly cartRepository: ICartRepository,
    private readonly settingRepository: ISettingRepository,
    private readonly scheduledNotificationService?: ScheduledNotificationService,
    private readonly stripeService?: StripeService,
    private readonly cacheService?: ICacheService,
  ) {}

  async isInventoryLimitEnabled(): Promise<boolean> {
    try {
      const val = await this.settingRepository.getSetting(LIMIT_ORDER_QUANTITY_SETTING_KEY);
      return val === 'true' || val === '1';
    } catch (err) {
      logger.warn(`Failed to read ${LIMIT_ORDER_QUANTITY_SETTING_KEY}: ${(err as Error).message}`);
      return false;
    }
  }

  async setInventoryLimitEnabled(
    enabled: boolean,
  ): Promise<{ limitOrderQuantityToAvailableInventory: boolean }> {
    await this.settingRepository.setSetting(
      LIMIT_ORDER_QUANTITY_SETTING_KEY,
      enabled ? 'true' : 'false',
    );

    if (enabled) {
      const itemIds = await this.cartRepository.findDistinctActiveItemIds();
      if (itemIds.length > 0) {
        await this.syncItemStockAvailability(itemIds);
      }
    }

    return { limitOrderQuantityToAvailableInventory: enabled };
  }

  async getAvailableStockByItemIds(
    itemIds: string[],
    tx?: Transaction,
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (itemIds.length === 0) return map;

    const uniqueItemIds = Array.from(new Set(itemIds));
    const exec = tx || db;
    const rows = await exec
      .select({
        itemId: inventory.itemId,
        total: sql<number>`COALESCE(SUM(${inventory.quantity}), 0)::int`,
      })
      .from(inventory)
      .where(
        and(
          inArray(inventory.itemId, uniqueItemIds),
          eq(inventory.status, 'in_stock'),
          gt(inventory.quantity, 0),
        ),
      )
      .groupBy(inventory.itemId);

    for (const r of rows) {
      map.set(r.itemId, Number(r.total) || 0);
    }
    return map;
  }

  async evaluateProductsAvailability(
    productIds: string[],
    tx?: Transaction,
  ): Promise<Map<string, ProductAvailabilityInfo>> {
    const result = new Map<string, ProductAvailabilityInfo>();
    if (productIds.length === 0) return result;

    const uniqueIds = Array.from(new Set(productIds));
    const exec = tx || db;
    const globalLimit = await this.isInventoryLimitEnabled();

    const prodRows = await exec
      .select({ product: products, item: items })
      .from(products)
      .leftJoin(items, eq(products.itemId, items.id))
      .where(inArray(products.id, uniqueIds));

    const itemIds = prodRows.map((r) => r.product.itemId).filter(Boolean);
    const stockMap = await this.getAvailableStockByItemIds(itemIds, tx);

    for (const row of prodRows) {
      const p = row.product;
      const availableQty = stockMap.get(p.itemId) || 0;
      const limitToInventory = globalLimit || p.saleMode === 'limit_to_inventory';
      const isDisabled =
        p.isArchived ||
        !p.isLive ||
        p.saleMode === 'off_sale' ||
        p.saleMode === 'remove_from_orders';

      let isAvailable = true;
      let reason: CartUnavailableReason | null = null;
      let message: string | null = null;

      if (isDisabled) {
        isAvailable = false;
        if (!p.isArchived && p.saleMode === 'limit_to_inventory' && availableQty <= 0) {
          reason = 'out_of_stock';
          message = UNAVAILABLE_MESSAGES.out_of_stock;
        } else {
          reason = 'product_disabled';
          message = UNAVAILABLE_MESSAGES.product_disabled;
        }
      } else if (limitToInventory && availableQty <= 0) {
        isAvailable = false;
        reason = 'out_of_stock';
        message = UNAVAILABLE_MESSAGES.out_of_stock;
      }

      result.set(p.id, {
        productId: p.id,
        itemId: p.itemId,
        name: p.merchandisingName,
        merchandisingName: p.merchandisingName,
        sellingPrice: p.sellingPrice,
        costPerUnit: row.item?.costPerUnit || 0,
        isLive: p.isLive,
        isArchived: p.isArchived,
        saleMode: p.saleMode,
        limitToInventory,
        availableQuantity: availableQty,
        isAvailable,
        reason,
        message,
      });
    }

    return result;
  }

  async handleProductDisabled(
    productIds: string[],
    options?: { removeFromOpenOrders?: boolean },
  ): Promise<void> {
    if (productIds.length === 0) return;

    await this.markActiveCartItemsUnavailable(productIds, 'product_disabled');

    if (options?.removeFromOpenOrders) {
      await this.removeUnavailableProductFromOpenOrders(productIds, 'product_disabled');
    }
  }

  async syncItemStockAvailability(itemIds: string[]): Promise<void> {
    if (itemIds.length === 0) return;

    const uniqueItemIds = Array.from(new Set(itemIds));
    const globalLimit = await this.isInventoryLimitEnabled();
    const stockMap = await this.getAvailableStockByItemIds(uniqueItemIds);

    const linkedProducts = await db
      .select()
      .from(products)
      .where(and(inArray(products.itemId, uniqueItemIds), eq(products.isArchived, false)));

    const outOfStockProductIds: string[] = [];

    for (const prod of linkedProducts) {
      const available = stockMap.get(prod.itemId) || 0;
      const limitApplies = globalLimit || prod.saleMode === 'limit_to_inventory';

      if (limitApplies && available <= 0) {
        if (prod.saleMode === 'limit_to_inventory' && prod.isLive) {
          await db
            .update(products)
            .set({ isLive: false, updatedAt: new Date() })
            .where(eq(products.id, prod.id));
        }
        outOfStockProductIds.push(prod.id);
      } else if (available > 0 && prod.saleMode === 'limit_to_inventory' && !prod.isLive) {
        await db
          .update(products)
          .set({ isLive: true, updatedAt: new Date() })
          .where(eq(products.id, prod.id));
      }
    }

    if (outOfStockProductIds.length > 0) {
      await this.markActiveCartItemsUnavailable(outOfStockProductIds, 'out_of_stock');
    }
  }

  private async markActiveCartItemsUnavailable(
    productIds: string[],
    reason: CartUnavailableReason,
  ): Promise<void> {
    const activeRows = await this.cartRepository.findActiveCartMatchesByProductIds(productIds);
    if (activeRows.length === 0) return;

    await this.cartRepository.markCartItemsUnavailable(
      activeRows.map((r) => r.cartItemId),
      reason,
      UNAVAILABLE_MESSAGES[reason],
      new Date(),
    );

    await this.notifyCustomers(
      activeRows.map((r) => ({
        userId: r.userId,
        productId: r.productId,
        productName: r.productName,
      })),
      reason,
    );
  }

  private async removeUnavailableProductFromOpenOrders(
    productIds: string[],
    reason: CartUnavailableReason,
  ): Promise<void> {
    const message = UNAVAILABLE_MESSAGES[reason];
    const matches = await db
      .select({
        orderId: orders.id,
        stripePaymentIntentId: orders.stripePaymentIntentId,
        deliveryFee: orders.deliveryFee,
        existingUnavailable: orders.unavailableItems,
        productId: orderItems.productId,
        quantity: orderItems.quantity,
        productName: products.merchandisingName,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(products, eq(orderItems.productId, products.id))
      .where(
        and(
          inArray(orderItems.productId, productIds),
          eq(orders.type, 'standard'),
          eq(orders.status, 'requested'),
          eq(orders.paymentStatus, 'unpaid'),
        ),
      );

    if (matches.length === 0) return;

    const byOrder = new Map<string, typeof matches>();
    for (const row of matches) {
      const list = byOrder.get(row.orderId) || [];
      list.push(row);
      byOrder.set(row.orderId, list);
    }

    const notifyList: { userId: string; productId: string; productName: string }[] = [];

    for (const [orderId, orderMatches] of byOrder.entries()) {
      const excludedIds = orderMatches.map((m) => m.productId);
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx
          .delete(orderItems)
          .where(and(eq(orderItems.orderId, orderId), inArray(orderItems.productId, excludedIds)));

        const remaining = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));

        const newTotalPrice = remaining.reduce(
          (sum, ri) => sum + Math.round(ri.price * ri.quantity),
          0,
        );
        const newTax = calculateStandardTaxCents(newTotalPrice, 'standard');

        const prevUnavailable = Array.isArray(orderMatches[0].existingUnavailable)
          ? orderMatches[0].existingUnavailable
          : [];
        const mergedUnavailable: OrderUnavailableItem[] = [
          ...prevUnavailable.filter((u) => !excludedIds.includes(u.productId)),
          ...orderMatches.map((m) => ({
            productId: m.productId,
            name: m.productName,
            merchandisingName: m.productName,
            requestedQuantity: m.quantity,
            availableQuantity: 0,
            reason,
            message,
            disabled: true as const,
            excludedAt: nowIso,
          })),
        ];

        await tx
          .update(orders)
          .set({
            totalPrice: newTotalPrice,
            tax: newTax,
            unavailableItems: mergedUnavailable,
            ...(remaining.length === 0 ? { status: 'cancelled', cancelledAt: new Date() } : {}),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, orderId));

        const stripeId = orderMatches[0].stripePaymentIntentId;
        if (stripeId && this.stripeService) {
          try {
            if (remaining.length === 0) {
              await this.stripeService.cancelPaymentIntent(stripeId, 'abandoned');
            } else {
              await this.stripeService.updatePaymentIntentAmount(
                stripeId,
                newTotalPrice + newTax + (orderMatches[0].deliveryFee || 0),
              );
            }
          } catch (stripeErr) {
            logger.warn(
              `Stripe update failed for order ${orderId}: ${(stripeErr as Error).message}`,
            );
          }
        }
      });

      try {
        await this.cacheService?.del(`order:${orderId}`);
      } catch {
        // non-fatal
      }

      const [cust] = await db
        .select({ userId: orderUsers.userId })
        .from(orderUsers)
        .innerJoin(roles, eq(orderUsers.roleId, roles.id))
        .where(and(eq(orderUsers.orderId, orderId), eq(roles.name, 'customer')))
        .limit(1);

      if (cust) {
        for (const m of orderMatches) {
          notifyList.push({
            userId: cust.userId,
            productId: m.productId,
            productName: m.productName,
          });
        }
      }
    }

    await this.notifyCustomers(notifyList, reason);
  }

  private async notifyCustomers(
    affected: { userId: string; productId: string; productName: string }[],
    reason: CartUnavailableReason,
  ): Promise<void> {
    if (!this.scheduledNotificationService || affected.length === 0) return;

    const copy = PUSH_NOTIFICATION_COPY[reason];
    const seen = new Set<string>();

    for (const entry of affected) {
      const key = `${entry.userId}:${entry.productId}:${reason}`;
      if (seen.has(key)) continue;
      seen.add(key);

      try {
        await this.scheduledNotificationService.sendDirectNotification(
          entry.userId,
          copy.title,
          copy.body,
          {
            type: 'order',
            category: 'orderUpdates',
            data: {
              type: 'cart_item_unavailable',
              reason,
              productId: entry.productId,
              productName: entry.productName,
            },
          },
        );
      } catch (err) {
        logger.warn(
          `Failed to send ${reason} notification to user ${entry.userId}: ${(err as Error).message}`,
        );
      }
    }
  }
}
