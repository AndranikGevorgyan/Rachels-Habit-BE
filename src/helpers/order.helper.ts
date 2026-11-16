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
  // 1% Virginia grocery sales tax on standard customer orders
  const tax = orderType === 'standard' ? Math.round(totalPrice * 0.01) : 0;

  return { totalPrice, deliveryFee, tax, verifiedItems };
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

export function getNextWeeklyOccurrence(
  dayNameOrIndex: string | number,
  timeStr: string = '12:00',
  now: Date = new Date(),
): Date {
  const daysMap: Record<string, number> = {
    sunday: 0,
    sun: 0,
    monday: 1,
    mon: 1,
    tuesday: 2,
    tue: 2,
    wednesday: 3,
    wed: 3,
    thursday: 4,
    thu: 4,
    friday: 5,
    fri: 5,
    saturday: 6,
    sat: 6,
  };

  let targetDay: number | undefined;
  if (typeof dayNameOrIndex === 'number') {
    targetDay = Math.abs(Math.floor(dayNameOrIndex)) % 7;
  } else if (typeof dayNameOrIndex === 'string') {
    const clean = dayNameOrIndex.trim().toLowerCase();
    targetDay = daysMap[clean] !== undefined ? daysMap[clean] : parseInt(clean, 10);
  }
  if (targetDay === undefined || isNaN(targetDay)) targetDay = 0; // Default to Sunday

  let [hr, mn] = [12, 0];
  const amPmMatch = (timeStr || '12:00').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (amPmMatch) {
    hr = parseInt(amPmMatch[1], 10);
    mn = parseInt(amPmMatch[2], 10);
    const mer = amPmMatch[3] ? amPmMatch[3].toUpperCase() : null;
    if (mer === 'PM' && hr < 12) hr += 12;
    if (mer === 'AM' && hr === 12) hr = 0;
  }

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
  const year = parseInt(getPart('year'), 10);
  const month = parseInt(getPart('month'), 10) - 1;
  const day = parseInt(getPart('day'), 10);

  const diff = (targetDay - currentDay + 7) % 7;

  const targetDateObj = new Date(Date.UTC(year, month, day + diff));
  const yStr = targetDateObj.getUTCFullYear();
  const mStr = String(targetDateObj.getUTCMonth() + 1).padStart(2, '0');
  const dStr = String(targetDateObj.getUTCDate()).padStart(2, '0');
  const hStr = String(hr).padStart(2, '0');
  const minStr = String(mn).padStart(2, '0');

  const probeUtc = new Date(
    Date.UTC(yStr, targetDateObj.getUTCMonth(), targetDateObj.getUTCDate(), hr, mn, 0),
  );
  const offsetParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'longOffset',
  }).formatToParts(probeUtc);
  const tzOffsetRaw = offsetParts.find((p) => p.type === 'timeZoneName')?.value || 'GMT-05:00';
  const isoOffset = tzOffsetRaw.replace('GMT', '') || '-05:00';

  let candidate = new Date(`${yStr}-${mStr}-${dStr}T${hStr}:${minStr}:00${isoOffset}`);
  if (candidate.getTime() <= now.getTime()) {
    const nextWeekObj = new Date(targetDateObj.getTime() + 7 * 86400000);
    const ny2 = nextWeekObj.getUTCFullYear();
    const nm2 = String(nextWeekObj.getUTCMonth() + 1).padStart(2, '0');
    const nd2 = String(nextWeekObj.getUTCDate()).padStart(2, '0');
    const probeUtc2 = new Date(
      Date.UTC(ny2, nextWeekObj.getUTCMonth(), nextWeekObj.getUTCDate(), hr, mn, 0),
    );
    const offsetParts2 = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      timeZoneName: 'longOffset',
    }).formatToParts(probeUtc2);
    const tzOffsetRaw2 = offsetParts2.find((p) => p.type === 'timeZoneName')?.value || 'GMT-05:00';
    const isoOffset2 = tzOffsetRaw2.replace('GMT', '') || '-05:00';
    candidate = new Date(`${ny2}-${nm2}-${nd2}T${hStr}:${minStr}:00${isoOffset2}`);
  }

  return candidate;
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
