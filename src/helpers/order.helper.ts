/* eslint-disable @typescript-eslint/no-explicit-any */
import { eq } from 'drizzle-orm';
import { products } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export async function verifyAndProcessOrderItems(
  tx: any,
  items: { productId: string; quantity: number; frequency?: 'one_time' | 'weekly' }[],
  orderType: 'standard' | 'distributor',
  deductStock: boolean,
) {
  let totalPrice = 0;
  const verifiedItems = [];

  for (const item of items) {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, item.productId))
      .limit(1);

    if (!product) {
      throw new NotFoundError(`Product with ID ${item.productId} not found`);
    }

    if (!product.inStock) {
      throw new BadRequestError(`Product ${product.name} is out of stock`);
    }

    if (orderType === 'standard' && deductStock) {
      if (product.stock < item.quantity) {
        throw new BadRequestError(
          `Insufficient stock for product ${product.name}. Available: ${product.stock}, Requested: ${item.quantity}`,
        );
      }
      const newStock = product.stock - item.quantity;
      await tx
        .update(products)
        .set({ stock: newStock, inStock: newStock > 0 })
        .where(eq(products.id, product.id));
    }

    const priceToUse =
      orderType === 'distributor' ? product.costPerUnit : product.sellingPrice;
    const itemTotal = Math.round(priceToUse * item.quantity);
    totalPrice += itemTotal;

    verifiedItems.push({
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      price: priceToUse,
      cost: product.costPerUnit,
      frequency: item.frequency || 'one_time',
    });
  }

  if (orderType === 'standard') {
    if (totalPrice < 2500) {
      throw new BadRequestError('Standard orders must have a minimum subtotal of $25.00');
    }
  }

  let deliveryFee = 0;
  if (orderType === 'standard' && totalPrice < 10000) {
    deliveryFee = 1000;
  }

  return { totalPrice, deliveryFee, verifiedItems };
}
