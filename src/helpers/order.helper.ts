import { Transaction } from '../db/connection';
import { eq } from 'drizzle-orm';
import { products, items } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { BUSINESS_RULES } from '../shared/constants';

export function calculateStandardTaxCents(
  subtotalCents: number,
  orderType: 'standard' | 'distributor' = 'standard',
): number {
  return orderType === 'standard' ? Math.round(subtotalCents * 0.01) : 0;
}

export async function verifyAndProcessOrderItems(
  tx: Transaction,
  orderItemsInput: {
    productId: string;
    quantity: number;
    frequency?: 'one_time' | 'weekly';
    preOrderInformation?: string | null;
  }[],
  orderType: 'standard' | 'distributor',
  options?: { skipMinimumSubtotalCheck?: boolean },
) {
  // Deduplicate incoming items by productId (merge quantities) to prevent composite PK violations
  const mergedInputMap = new Map<
    string,
    {
      productId: string;
      quantity: number;
      frequency?: 'one_time' | 'weekly';
      preOrderInformation?: string | null;
    }
  >();
  for (const oi of orderItemsInput) {
    const existing = mergedInputMap.get(oi.productId);
    if (existing) {
      existing.quantity += oi.quantity;
      if (oi.frequency === 'weekly') {
        existing.frequency = 'weekly';
      }
      if (oi.preOrderInformation !== undefined) {
        existing.preOrderInformation = oi.preOrderInformation;
      }
    } else {
      mergedInputMap.set(oi.productId, { ...oi });
    }
  }
  const deduplicatedItems = Array.from(mergedInputMap.values());

  let totalPrice = 0;
  const verifiedItems = [];

  for (const oi of deduplicatedItems) {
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

  if (orderType === 'standard' && !options?.skipMinimumSubtotalCheck) {
    const hasWeeklyItems = verifiedItems.some((i) => i.frequency === 'weekly');
    if (!hasWeeklyItems && totalPrice < BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS) {
      throw new BadRequestError('Standard orders must have a minimum subtotal of $100.00');
    }
  }

  const deliveryFee = 0; // Delivery is always free
  // 1% Virginia grocery sales tax on standard customer orders
  const tax = calculateStandardTaxCents(totalPrice, orderType);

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

const WEEKDAY_INDEX_MAP: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const CANONICAL_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export function normalizeWeekdayName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/^every\s+/i, '')
    .trim();
  if (!cleaned) return undefined;
  const idx = WEEKDAY_INDEX_MAP[cleaned];
  return idx !== undefined ? CANONICAL_WEEKDAYS[idx] : undefined;
}

export function extractNyWeekdayAndTime(date: Date): { dayOfWeek: string; time: string } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const weekday = normalizeWeekdayName(getPart('weekday')) || 'Sunday';
  const hour = String(parseInt(getPart('hour'), 10) % 24).padStart(2, '0');
  const minute = getPart('minute').padStart(2, '0');
  return { dayOfWeek: weekday, time: `${hour}:${minute}` };
}

function resolveNyWallClockDate(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const yStr = String(year);
  const mStr = String(monthIndex + 1).padStart(2, '0');
  const dStr = String(day).padStart(2, '0');
  const hStr = String(hour).padStart(2, '0');
  const minStr = String(minute).padStart(2, '0');

  const getOffsetAt = (probe: Date): string => {
    const offsetParts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      timeZoneName: 'longOffset',
    }).formatToParts(probe);
    const tzOffsetRaw = offsetParts.find((p) => p.type === 'timeZoneName')?.value || 'GMT-05:00';
    return tzOffsetRaw.replace('GMT', '') || '-05:00';
  };

  // Approximate UTC moment for ET (+5h) to determine initial EST/EDT offset, then refine once
  const approxUtc = new Date(Date.UTC(year, monthIndex, day, hour + 5, minute, 0));
  const offset1 = getOffsetAt(approxUtc);
  const candidate1 = new Date(`${yStr}-${mStr}-${dStr}T${hStr}:${minStr}:00${offset1}`);
  const offset2 = getOffsetAt(candidate1);
  if (offset2 !== offset1) {
    return new Date(`${yStr}-${mStr}-${dStr}T${hStr}:${minStr}:00${offset2}`);
  }
  return candidate1;
}

export function getNextWeeklyOccurrence(
  dayNameOrIndex: string | number,
  timeStr: string = '12:00',
  now: Date = new Date(),
): Date {
  let targetDay: number | undefined;
  if (typeof dayNameOrIndex === 'number') {
    targetDay = Math.abs(Math.floor(dayNameOrIndex)) % 7;
  } else if (typeof dayNameOrIndex === 'string') {
    const clean = dayNameOrIndex
      .trim()
      .toLowerCase()
      .replace(/^every\s+/i, '')
      .trim();
    targetDay =
      WEEKDAY_INDEX_MAP[clean] !== undefined ? WEEKDAY_INDEX_MAP[clean] : parseInt(clean, 10);
  }
  if (targetDay === undefined || isNaN(targetDay)) targetDay = 0; // Default to Sunday

  let [hr, mn] = [12, 0];
  const cleanedTime = (timeStr || '12:00')
    .trim()
    .replace(/\s*(ET|EST|EDT)$/i, '')
    .trim();
  const fullTimeMatch = cleanedTime.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  const hourOnlyMatch = cleanedTime.match(/^(\d{1,2})\s*(AM|PM)$/i);
  if (fullTimeMatch) {
    hr = parseInt(fullTimeMatch[1], 10);
    mn = parseInt(fullTimeMatch[2], 10);
    const mer = fullTimeMatch[3] ? fullTimeMatch[3].toUpperCase() : null;
    if (mer === 'PM' && hr < 12) hr += 12;
    if (mer === 'AM' && hr === 12) hr = 0;
  } else if (hourOnlyMatch) {
    hr = parseInt(hourOnlyMatch[1], 10);
    mn = 0;
    const mer = hourOnlyMatch[2].toUpperCase();
    if (mer === 'PM' && hr < 12) hr += 12;
    if (mer === 'AM' && hr === 12) hr = 0;
  }
  hr = Math.max(0, Math.min(23, isNaN(hr) ? 12 : hr));
  mn = Math.max(0, Math.min(59, isNaN(mn) ? 0 : mn));

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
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
  let candidate = resolveNyWallClockDate(
    targetDateObj.getUTCFullYear(),
    targetDateObj.getUTCMonth(),
    targetDateObj.getUTCDate(),
    hr,
    mn,
  );
  if (candidate.getTime() <= now.getTime()) {
    const nextWeekObj = new Date(
      Date.UTC(
        targetDateObj.getUTCFullYear(),
        targetDateObj.getUTCMonth(),
        targetDateObj.getUTCDate() + 7,
      ),
    );
    candidate = resolveNyWallClockDate(
      nextWeekObj.getUTCFullYear(),
      nextWeekObj.getUTCMonth(),
      nextWeekObj.getUTCDate(),
      hr,
      mn,
    );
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

/** Normalizes optional customer/delivery note fields across aliases; empty string clears to null. */
export function resolveCustomerNoteInput(input?: {
  customerNotes?: string | null;
  deliveryNotes?: string | null;
  customerNote?: string | null;
  notes?: string | null;
  note?: string | null;
}): string | null | undefined {
  if (!input) return undefined;
  const raw =
    input.customerNotes !== undefined
      ? input.customerNotes
      : input.deliveryNotes !== undefined
        ? input.deliveryNotes
        : input.customerNote !== undefined
          ? input.customerNote
          : input.notes !== undefined
            ? input.notes
            : input.note;
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = String(raw).trim();
  return trimmed ? trimmed : null;
}
