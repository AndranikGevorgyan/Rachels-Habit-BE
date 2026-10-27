import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { env } from '../config/env';

/**
 * Calculates the start (Sunday 00:00:00.000) and end (Saturday 23:59:59.999) of the
 * calendar delivery week for a given delivery date.
 */
export function getDeliveryWeekRange(deliveryDate: Date): { startOfWeek: Date; endOfWeek: Date } {
  const d = new Date(deliveryDate);
  const day = d.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const startOfWeek = new Date(d);
  startOfWeek.setDate(d.getDate() - day);
  startOfWeek.setHours(0, 0, 0, 0);

  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  endOfWeek.setHours(23, 59, 59, 999);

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

  return { limit: 30, source: 'default' };
}
