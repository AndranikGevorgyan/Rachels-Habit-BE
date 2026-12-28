import { eq } from 'drizzle-orm';
import { Transaction } from '../db/connection';
import { products, inventory, orderItems } from '../entities';

export async function returnItemsStock(
  tx: Transaction,
  itemsList: { productId: string; quantity: number }[],
) {
  for (const item of itemsList) {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, item.productId))
      .limit(1);
    if (product) {
      await tx.insert(inventory).values({
        itemId: product.itemId,
        quantity: item.quantity,
        status: 'in_stock',
        location: 'Returned',
      });
    }
  }
}

export async function receiveItemsStock(
  tx: Transaction,
  itemsList: { productId: string; quantity: number; expirationDate?: string }[],
  distributorOrderId?: string,
) {
  for (const item of itemsList) {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, item.productId))
      .limit(1);
    if (product) {
      await tx.insert(inventory).values({
        itemId: product.itemId,
        quantity: item.quantity,
        status: 'in_stock',
        location: 'Warehouse',
        distributorOrderId,
        expirationDate: item.expirationDate ? new Date(item.expirationDate) : undefined,
      });
    }
  }
}

export async function deductItemsStock(
  tx: Transaction,
  itemsList: { productId: string; quantity: number }[],
) {
  for (const item of itemsList) {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, item.productId))
      .limit(1);
    if (product) {
      await tx.insert(inventory).values({
        itemId: product.itemId,
        quantity: -item.quantity,
        status: 'shipped',
        location: 'Sold',
      });
    }
  }
}

/** Resolves the packed/taken quantity for an order item from explicit packedQuantity, picks, or packed flag. */
export function resolveItemPackedQuantity(item: {
  quantity: number;
  packed?: boolean | null;
  packedQuantity?: number | null;
  picks?: { quantity: number }[] | null;
}): number {
  if (item.packedQuantity !== null && item.packedQuantity !== undefined) {
    return Number(item.packedQuantity);
  }
  if (Array.isArray(item.picks) && item.picks.length > 0) {
    return item.picks.reduce((sum, pick) => sum + (Number(pick.quantity) || 0), 0);
  }
  return item.packed ? Number(item.quantity) || 0 : 0;
}

/**
 * Restores previously picked inventory stock for a single order item back to `in_stock`
 * using row-level `FOR UPDATE` locking.
 */
export async function restoreOrderItemPicks(
  tx: Transaction,
  item: {
    quantity: number;
    packedQuantity?: number | null;
    inventoryRecordId?: string | null;
    picks?: { inventoryRecordId: string; location: string; quantity: number }[] | null;
  },
  options?: { recreateMissingFromItemId?: string | null },
): Promise<void> {
  if (item.picks && item.picks.length > 0) {
    for (const pick of item.picks) {
      const [inv] = await tx
        .select()
        .from(inventory)
        .where(eq(inventory.id, pick.inventoryRecordId))
        .for('update')
        .limit(1);
      if (inv) {
        await tx
          .update(inventory)
          .set({
            quantity: inv.quantity + Math.round(pick.quantity),
            status: 'in_stock',
            updatedAt: new Date(),
          })
          .where(eq(inventory.id, inv.id));
      } else if (options?.recreateMissingFromItemId) {
        await tx.insert(inventory).values({
          itemId: options.recreateMissingFromItemId,
          quantity: Math.round(pick.quantity),
          location: pick.location,
          status: 'in_stock',
        });
      }
    }
    return;
  }

  if (item.inventoryRecordId) {
    const [inv] = await tx
      .select()
      .from(inventory)
      .where(eq(inventory.id, item.inventoryRecordId))
      .for('update')
      .limit(1);
    const restoreQty = Math.round(item.packedQuantity ?? item.quantity);
    if (inv && restoreQty > 0) {
      await tx
        .update(inventory)
        .set({
          quantity: inv.quantity + restoreQty,
          status: 'in_stock',
          updatedAt: new Date(),
        })
        .where(eq(inventory.id, inv.id));
    }
  }
}

async function restorePickedItemsForCancelledOrder(tx: Transaction, orderId: string) {
  const existingOrderItems = await tx
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));

  for (const item of existingOrderItems) {
    await restoreOrderItemPicks(tx, item);
  }

  await tx
    .update(orderItems)
    .set({
      packed: false,
      packedQuantity: 0,
      picks: null,
      inventoryRecordId: null,
      coolerId: null,
    })
    .where(eq(orderItems.orderId, orderId));
}

export async function adjustStockForStatusChange(
  tx: Transaction,
  orderType: string,
  oldStatus: string,
  newStatus: string,
  itemsList: { productId: string; quantity: number }[],
  orderId?: string,
) {
  if (orderType === 'standard') {
    const postWarehouse = ['on_route', 'delivered', 'cooler_pickup', 'return', 'archived'];
    const wasPost = postWarehouse.includes(oldStatus);
    const isPost = postWarehouse.includes(newStatus);

    if (!wasPost && isPost) {
      await deductItemsStock(tx, itemsList);
    } else if (wasPost && !isPost) {
      await returnItemsStock(tx, itemsList);
    } else if (
      !wasPost &&
      newStatus === 'cancelled' &&
      orderId &&
      ['packing', 'cooler_ready', 'loaded'].includes(oldStatus)
    ) {
      await restorePickedItemsForCancelledOrder(tx, orderId);
    }
  } else if (orderType === 'distributor') {
    if (oldStatus === 'delivered' && newStatus === 'cancelled') {
      if (orderId) {
        await tx.delete(inventory).where(eq(inventory.distributorOrderId, orderId));
      } else {
        await deductItemsStock(tx, itemsList);
      }
    }
  }
}
