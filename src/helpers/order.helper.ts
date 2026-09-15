import { db } from '../db/connection';
import { eq, sum } from 'drizzle-orm';
import { products, items, inventory } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { BUSINESS_RULES } from '../shared/constants';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function verifyAndProcessOrderItems(
  tx: Transaction,
  orderItemsInput: { productId: string; quantity: number; frequency?: 'one_time' | 'weekly' }[],
  orderType: 'standard' | 'distributor',
  deductStock: boolean,
) {
  let totalPrice = 0;
  const verifiedItems = [];

  for (const oi of orderItemsInput) {
    const [productWithItem] = await tx
      .select({
        product: products,
        item: items,
      })
      .from(products)
      .innerJoin(items, eq(products.itemId, items.id))
      .where(eq(products.id, oi.productId))
      .limit(1);

    if (!productWithItem) {
      throw new NotFoundError(`Product with ID ${oi.productId} not found`);
    }

    const { product, item } = productWithItem;

    // Calculate current stock from inventory table
    const [stockResult] = await tx
      .select({ totalStock: sum(inventory.quantity) })
      .from(inventory)
      .where(eq(inventory.itemId, item.id));

    const currentStock = parseInt(stockResult?.totalStock || '0', 10);
    const inStock = currentStock > 0;

    if (orderType === 'standard' && deductStock) {
      if (!inStock) {
        throw new BadRequestError(`Product ${product.merchandisingName} is out of stock`);
      }
      if (currentStock < oi.quantity) {
        throw new BadRequestError(
          `Insufficient stock for product ${product.merchandisingName}. Available: ${currentStock}, Requested: ${oi.quantity}`,
        );
      }

      // Basic FIFO stock deduction from inventory could go here,
      // but for now we'll just insert a negative inventory record to represent the sale
      await tx.insert(inventory).values({
        itemId: item.id,
        quantity: -oi.quantity,
      });
    }

    const priceToUse = orderType === 'distributor' ? item.buyingPrice : product.sellingPrice;
    const itemTotal = Math.round(priceToUse * oi.quantity);
    totalPrice += itemTotal;

    verifiedItems.push({
      productId: product.id,
      name: product.merchandisingName,
      quantity: oi.quantity,
      price: priceToUse,
      cost: item.costPerUnit,
      frequency: oi.frequency || 'one_time',
    });
  }

  if (orderType === 'standard') {
    if (totalPrice < BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS) {
      throw new BadRequestError('Standard orders must have a minimum subtotal of $25.00');
    }
  }

  let deliveryFee = 0;
  if (orderType === 'standard' && totalPrice < BUSINESS_RULES.FREE_DELIVERY_THRESHOLD_CENTS) {
    deliveryFee = BUSINESS_RULES.STANDARD_DELIVERY_FEE_CENTS;
  }

  return { totalPrice, deliveryFee, verifiedItems };
}
