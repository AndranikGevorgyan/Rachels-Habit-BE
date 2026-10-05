import { Transaction } from '../db/connection';
import { eq } from 'drizzle-orm';
import { products, items } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { BUSINESS_RULES } from '../shared/constants';

export async function verifyAndProcessOrderItems(
  tx: Transaction,
  orderItemsInput: { productId: string; quantity: number; frequency?: 'one_time' | 'weekly' }[],
  orderType: 'standard' | 'distributor',
  _deductStock: boolean,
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

export function validateOrderEditable(
  deliveryDate: Date | null,
  action: 'cancelled' | 'edited' = 'edited',
) {
  if (deliveryDate) {
    const threeDaysFromNow = new Date();
    threeDaysFromNow.setDate(threeDaysFromNow.getDate() + 3);
    if (new Date(deliveryDate) <= threeDaysFromNow) {
      throw new BadRequestError(`Orders cannot be ${action} within 3 days of delivery`);
    }
  }
}
