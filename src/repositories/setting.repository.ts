import { eq } from 'drizzle-orm';
import { db } from '../db/connection';
import { settings } from '../entities/setting.entity';
import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';

export class SettingRepository implements ISettingRepository {
  async getSetting(key: string): Promise<string | null> {
    const existing = await db.select().from(settings).where(eq(settings.key, key)).limit(1);

    return existing.length > 0 ? existing[0].value : null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    const existing = await db.select().from(settings).where(eq(settings.key, key)).limit(1);

    if (existing.length > 0) {
      await db.update(settings).set({ value, updatedAt: new Date() }).where(eq(settings.key, key));
    } else {
      await db.insert(settings).values({ key, value });
    }
  }
}
