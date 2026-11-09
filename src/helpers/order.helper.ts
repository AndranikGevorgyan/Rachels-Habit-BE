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
    const hasWeeklyItems = verifiedItems.some((i) => i.frequency === 'weekly');
    if (!hasWeeklyItems && totalPrice < BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS) {
      throw new BadRequestError('Standard orders must have a minimum subtotal of $100.00');
    }
  }

  const deliveryFee = 0; // Delivery is always free

  return { totalPrice, deliveryFee, verifiedItems };
}

export function getOrderCutoffDate(deliveryDate: Date | string | null): Date | null {
  if (!deliveryDate) return null;
  const del = new Date(deliveryDate);
  if (isNaN(del.getTime())) return null;

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });

  const parts = formatter.formatToParts(del);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';

  const weekday = getPart('weekday');
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const dayOfWeek = weekdayMap[weekday] ?? del.getDay();
  const daysBackToSunday = dayOfWeek === 0 ? 7 : dayOfWeek;

  const year = parseInt(getPart('year'), 10);
  const month = parseInt(getPart('month'), 10) - 1;
  const day = parseInt(getPart('day'), 10);

  const sundayDate = new Date(Date.UTC(year, month, day - daysBackToSunday));
  const sunYear = sundayDate.getUTCFullYear();
  const sunMonth = String(sundayDate.getUTCMonth() + 1).padStart(2, '0');
  const sunDay = String(sundayDate.getUTCDate()).padStart(2, '0');

  const probeUtc = new Date(
    Date.UTC(
      sundayDate.getUTCFullYear(),
      sundayDate.getUTCMonth(),
      sundayDate.getUTCDate(),
      21,
      0,
      0,
    ),
  );
  const offsetParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'longOffset',
  }).formatToParts(probeUtc);
  const tzOffsetRaw = offsetParts.find((p) => p.type === 'timeZoneName')?.value || 'GMT-04:00';
  const isoOffset = tzOffsetRaw.replace('GMT', '') || '-04:00';

  // Order update/cancel deadline is Sunday 9:00 PM America/New_York (EST/EDT)
  return new Date(`${sunYear}-${sunMonth}-${sunDay}T21:00:00${isoOffset}`);
}

export function getUpcomingCutoffDate(now: Date = new Date()): Date {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
    weekday: 'short',
  });

  const parts = formatter.formatToParts(now);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const currentDay = weekdayMap[getPart('weekday')] ?? now.getDay();
  const currentHour = parseInt(getPart('hour'), 10) % 24;
  const year = parseInt(getPart('year'), 10);
  const month = parseInt(getPart('month'), 10) - 1;
  const day = parseInt(getPart('day'), 10);

  let daysUntilSunday = (7 - currentDay) % 7;
  if (currentDay === 0 && currentHour >= 21) {
    daysUntilSunday = 7;
  }

  const targetSunday = new Date(Date.UTC(year, month, day + daysUntilSunday));
  const sunYear = targetSunday.getUTCFullYear();
  const sunMonth = String(targetSunday.getUTCMonth() + 1).padStart(2, '0');
  const sunDay = String(targetSunday.getUTCDate()).padStart(2, '0');

  const probeUtc = new Date(
    Date.UTC(sunYear, targetSunday.getUTCMonth(), targetSunday.getUTCDate(), 21, 0, 0),
  );
  const offsetParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'longOffset',
  }).formatToParts(probeUtc);
  const tzOffsetRaw = offsetParts.find((p) => p.type === 'timeZoneName')?.value || 'GMT-04:00';
  const isoOffset = tzOffsetRaw.replace('GMT', '') || '-04:00';

  return new Date(`${sunYear}-${sunMonth}-${sunDay}T21:00:00${isoOffset}`);
}

export function isOrderPastCustomerCutoff(
  deliveryDate: Date | null,
  now: Date = new Date(),
): boolean {
  const cutoff = getOrderCutoffDate(deliveryDate);
  if (!cutoff) return false;
  return now.getTime() >= cutoff.getTime();
}

export function validateOrderEditable(
  deliveryDate: Date | null,
  action: 'cancelled' | 'edited' = 'edited',
) {
  if (deliveryDate) {
    if (isOrderPastCustomerCutoff(deliveryDate)) {
      throw new BadRequestError(
        `Orders cannot be ${action} after the deadline (Sunday 9:00 PM GMT-4) as products have already been ordered for this delivery`,
      );
    }
  }
}
