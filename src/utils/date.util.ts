import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { env } from '../config/env';

/**
 * Calculates the start (Sunday 00:00:00.000) and end (Saturday 23:59:59.999) of the
 * calendar delivery week for a given delivery date.
 */
export function getDeliveryWeekRange(deliveryDate: Date): { startOfWeek: Date; endOfWeek: Date } {
  const d = new Date(deliveryDate);
  const day = d.getUTCDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const startOfWeek = new Date(d);
  startOfWeek.setUTCDate(d.getUTCDate() - day);
  startOfWeek.setUTCHours(0, 0, 0, 0);

  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setUTCDate(startOfWeek.getUTCDate() + 6);
  endOfWeek.setUTCHours(23, 59, 59, 999);

  return { startOfWeek, endOfWeek };
}

/**
 * Resolves the active weekly order capacity limit.
 * Checks the database settings table first (key: 'weekly_order_limit'),
 * then falls back to process.env.WEEKLY_ORDER_LIMIT, and defaults to 30.
 */
export async function resolveWeeklyOrderLimit(
  settingRepository: ISettingRepository,
): Promise<{ limit: number; source: 'database' | 'env' | 'default' }> {
  try {
    const dbValue = await settingRepository.getSetting('weekly_order_limit');
    if (dbValue !== null && dbValue.trim() !== '') {
      const parsed = parseInt(dbValue, 10);
      if (!isNaN(parsed) && parsed > 0) {
        return { limit: parsed, source: 'database' };
      }
    }
  } catch {
    // Fall through on DB error
  }

  if (typeof env.WEEKLY_ORDER_LIMIT === 'number' && env.WEEKLY_ORDER_LIMIT > 0) {
    return { limit: env.WEEKLY_ORDER_LIMIT, source: 'env' };
  }

  return { limit: 3, source: 'default' };
}

/**
 * Calculates the expected delivery date for a distributor given their deliverySchedule
 * and a target customer delivery date.
 * Finds the scheduled delivery day that falls closest on or before the customer delivery date.
 */
export function calculateExpectedDistributorDeliveryDate(
  schedule: unknown,
  customerDeliveryDate: Date | string,
): Date | null {
  if (!schedule || !customerDeliveryDate) return null;

  const cDate = new Date(customerDeliveryDate);
  if (isNaN(cDate.getTime())) return null;

  const daysOfWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  const rawDays: string[] = [];
  if (Array.isArray(schedule)) {
    for (const item of schedule) {
      if (typeof item === 'string') {
        rawDays.push(item);
      } else if (item && typeof item === 'object') {
        const d = (item as { day?: string }).day;
        if (typeof d === 'string') rawDays.push(d);
        const ds = (item as { days?: string[] }).days;
        if (Array.isArray(ds)) rawDays.push(...ds);
      }
    }
  } else if (schedule && typeof schedule === 'object') {
    const d = (schedule as { day?: string }).day;
    if (typeof d === 'string') rawDays.push(d);
    const ds = (schedule as { days?: string[] }).days;
    if (Array.isArray(ds)) rawDays.push(...ds);
  }

  const validDayIndices = Array.from(
    new Set(
      rawDays.map((d) => daysOfWeek.indexOf(d.trim().toLowerCase())).filter((idx) => idx !== -1),
    ),
  );

  if (validDayIndices.length === 0) {
    return null;
  }

  const customerDayIdx = cDate.getDay();

  // Find the scheduled delivery day on or before the customer delivery date
  // with minimum days difference before the customer delivery date.
  let minDaysBefore = 7;
  for (const sIdx of validDayIndices) {
    const daysBefore = (customerDayIdx - sIdx + 7) % 7;
    if (daysBefore < minDaysBefore) {
      minDaysBefore = daysBefore;
    }
  }

  const result = new Date(cDate);
  result.setDate(cDate.getDate() - minDaysBefore);
  result.setHours(0, 0, 0, 0);
  return result;
}

export const DEFAULT_CALENDAR_WEEKS_BACK = 3;

/**
 * Returns the inclusive UTC start-of-day cutoff `weeksBack` weeks before `referenceDate`
 * (defaults to 3 weeks / 21 days back) for calendar carousel lookback queries.
 */
export function getCalendarLookbackStart(
  weeksBack: number = DEFAULT_CALENDAR_WEEKS_BACK,
  referenceDate: Date = new Date(),
): Date {
  const safeWeeks = Math.max(0, Math.min(52, Math.floor(weeksBack)));
  const start = new Date(referenceDate);
  start.setUTCDate(start.getUTCDate() - safeWeeks * 7);
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

/**
 * Generates weekly Wednesday noon-UTC delivery dates covering `weeksBack` past weeks
 * through `weeksForward` upcoming weeks relative to `referenceDate`.
 */
export function getRecentWeeklyWednesdayDates(
  weeksBack: number = DEFAULT_CALENDAR_WEEKS_BACK,
  weeksForward: number = 1,
  referenceDate: Date = new Date(),
): Date[] {
  const safeBack = Math.max(0, Math.min(52, Math.floor(weeksBack)));
  const safeForward = Math.max(0, Math.min(52, Math.floor(weeksForward)));

  const ref = new Date(referenceDate);
  ref.setUTCHours(12, 0, 0, 0);

  const daysUntilWed = (3 - ref.getUTCDay() + 7) % 7;
  const currentCycleWed = new Date(ref);
  currentCycleWed.setUTCDate(ref.getUTCDate() + daysUntilWed);

  const dates: Date[] = [];
  for (let offset = -safeBack; offset <= safeForward; offset++) {
    const d = new Date(currentCycleWed);
    d.setUTCDate(currentCycleWed.getUTCDate() + offset * 7);
    dates.push(d);
  }
  return dates;
}
