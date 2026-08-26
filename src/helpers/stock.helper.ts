/* eslint-disable @typescript-eslint/no-explicit-any */
import { eq } from 'drizzle-orm';
import { products } from '../entities';
import { BadRequestError } from '../shared/errors/app-error';

export async function returnItemsStock(
  tx: any,
  itemsList: { productId: string; quantity: number }[],
) {
  for (const item of itemsList) {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, item.productId))
      .limit(1);
    if (product) {
      const newStock = product.stock + item.quantity;
      await tx
        .update(products)
        .set({ stock: newStock, inStock: newStock > 0 })
        .where(eq(products.id, product.id));
    }
  }
}

export async function deductItemsStock(
  tx: any,
  itemsList: { productId: string; quantity: number }[],
) {
  for (const item of itemsList) {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, item.productId))
      .limit(1);
    if (product) {
      if (product.stock < item.quantity) {
        throw new BadRequestError(
          `Insufficient stock for product: ${product.name}. Available: ${product.stock}, Required: ${item.quantity}`,
        );
      }
      const newStock = product.stock - item.quantity;
      await tx
        .update(products)
        .set({ stock: newStock, inStock: newStock > 0 })
        .where(eq(products.id, product.id));
    }
  }
}

export async function adjustStockForStatusChange(
  tx: any,
  orderType: string,
  oldStatus: string,
  newStatus: string,
  itemsList: { productId: string; quantity: number }[],
) {
  if (orderType === 'standard') {
    if (newStatus === 'cancelled') {
      await returnItemsStock(tx, itemsList);
    } else if (oldStatus === 'cancelled') {
      await deductItemsStock(tx, itemsList);
    }
  } else if (orderType === 'distributor') {
    if (newStatus === 'delivered') {
      await returnItemsStock(tx, itemsList);
    } else if (oldStatus === 'delivered') {
      await deductItemsStock(tx, itemsList);
    }
  }
}
