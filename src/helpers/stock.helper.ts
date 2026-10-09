import { eq } from 'drizzle-orm';
import { Transaction } from '../db/connection';
import { products, inventory } from '../entities';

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

export async function adjustStockForStatusChange(
  tx: Transaction,
  orderType: string,
  oldStatus: string,
  newStatus: string,
  itemsList: { productId: string; quantity: number }[],
  _orderId?: string,
) {
  if (orderType === 'standard') {
    const postWarehouse = ['on_route', 'delivered', 'cooler_pickup', 'return', 'archived'];
    const wasPost = postWarehouse.includes(oldStatus);
    const isPost = postWarehouse.includes(newStatus);

    if (!wasPost && isPost) {
      await deductItemsStock(tx, itemsList);
    } else if (wasPost && !isPost) {
      await returnItemsStock(tx, itemsList);
    }
  } else if (orderType === 'distributor') {
    // Distributor order stock is stored through the dedicated warehouse receiving workflow
    // (POST /inventory/store) where items are inspected and assigned physical locations.
    // Auto-inserting unlocated stock here on status 'delivered' causes double inventory allocation.
    if (oldStatus === 'delivered' && newStatus === 'cancelled') {
      await deductItemsStock(tx, itemsList);
    }
  }
}
