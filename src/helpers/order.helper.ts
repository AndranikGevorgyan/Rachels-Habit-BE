import { Transaction } from '../db/connection';
import { eq } from 'drizzle-orm';
import { products, items } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { BUSINESS_RULES } from '../shared/constants';

export async function verifyAndProcessOrderItems(
  tx: Transaction,
  orderItemsInput: {
    productId: string;
    quantity: number;
    frequency?: 'one_time' | 'weekly';
    preOrderInformation?: string | null;
  }[],
  orderType: 'standard' | 'distributor',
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

    const preOrderInfo =
      oi.preOrderInformation !== undefined
        ? oi.preOrderInformation
        : product.preOrderInformation || item.preOrderInformation || null;

    verifiedItems.push({
      productId: product.id,
      name: product.merchandisingName,
      quantity: oi.quantity,
      price: priceToUse,
      cost: item.costPerUnit,
      frequency: oi.frequency || 'one_time',
      preOrderInformation: preOrderInfo,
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

export function isOrderPastCustomerCutoff(
  deliveryDate: Date | null,
  now: Date = new Date(),
): boolean {
  if (!deliveryDate) return false;
  const del = new Date(deliveryDate);
  if (isNaN(del.getTime())) return false;

  // 1. Calculate 3 days before delivery date at start of day (00:00:00)
  const threeDaysBefore = new Date(del);
  threeDaysBefore.setDate(threeDaysBefore.getDate() - 3);
  threeDaysBefore.setHours(0, 0, 0, 0);

  // 2. Also calculate the Saturday prior to the delivery date at start of day (00:00:00)
  const dayOfWeek = del.getDay(); // 0: Sun, 1: Mon, ..., 6: Sat
  const daysBackToSaturday = (dayOfWeek + 1) % 7 || 7;
  const saturdayBefore = new Date(del);
  saturdayBefore.setDate(saturdayBefore.getDate() - daysBackToSaturday);
  saturdayBefore.setHours(0, 0, 0, 0);

  // Cutoff is the Saturday prior to delivery (or 3 days before, whichever is earlier)
  const cutoff = saturdayBefore < threeDaysBefore ? saturdayBefore : threeDaysBefore;
  return now.getTime() >= cutoff.getTime();
}

export function validateOrderEditable(
  deliveryDate: Date | null,
  action: 'cancelled' | 'edited' = 'edited',
) {
  if (deliveryDate) {
    if (isOrderPastCustomerCutoff(deliveryDate)) {
      throw new BadRequestError(
        `Orders cannot be ${action} on or after Saturday / within 3 days of delivery as products have already been ordered from distributors`,
      );
    }
  }
}
