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
    await db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value, updatedAt: new Date() },
      });
  }
}
