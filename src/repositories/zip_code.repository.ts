import { eq, ilike, or, sql, asc } from 'drizzle-orm';
import { db } from '../db/connection';
import { zipCodes, ZipCode } from '../entities/zip_code.entity';
import { IZipCodeRepository } from '../interfaces/repositories/zip_code.repository.interface';

export class ZipCodeRepository implements IZipCodeRepository {
  private tableEnsured = false;

  private async ensureTable(): Promise<void> {
    if (this.tableEnsured) return;
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "zip_codes" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "zip_code" varchar(20) NOT NULL UNIQUE,
        "city" varchar(100),
        "state" varchar(100),
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
      );
    `);
    this.tableEnsured = true;
  }

  async findAll(search?: string): Promise<ZipCode[]> {
    await this.ensureTable();
    if (search && search.trim()) {
      const pattern = `%${search.trim()}%`;
      return db
        .select()
        .from(zipCodes)
        .where(
          or(
            ilike(zipCodes.zipCode, pattern),
            ilike(zipCodes.city, pattern),
            ilike(zipCodes.state, pattern),
          ),
        )
        .orderBy(asc(zipCodes.zipCode));
    }
    return db.select().from(zipCodes).orderBy(asc(zipCodes.zipCode));
  }

  async findById(id: string): Promise<ZipCode | null> {
    await this.ensureTable();
    const [found] = await db.select().from(zipCodes).where(eq(zipCodes.id, id)).limit(1);
    return found || null;
  }

  async findByZipCode(zipCode: string): Promise<ZipCode | null> {
    await this.ensureTable();
    const normalized = zipCode.trim();
    const baseFive = normalized.split('-')[0].trim();

    const [found] = await db
      .select()
      .from(zipCodes)
      .where(or(eq(zipCodes.zipCode, normalized), eq(zipCodes.zipCode, baseFive)))
      .limit(1);
    return found || null;
  }

  async create(data: {
    zipCode: string;
    city?: string | null;
    state?: string | null;
  }): Promise<ZipCode> {
    await this.ensureTable();
    const [created] = await db
      .insert(zipCodes)
      .values({
        zipCode: data.zipCode.trim(),
        city: data.city || null,
        state: data.state || null,
      })
      .returning();
    return created;
  }

  async deleteById(id: string): Promise<boolean> {
    await this.ensureTable();
    const deleted = await db
      .delete(zipCodes)
      .where(eq(zipCodes.id, id))
      .returning({ id: zipCodes.id });
    return deleted.length > 0;
  }

  async deleteByZipCode(zipCode: string): Promise<boolean> {
    await this.ensureTable();
    const deleted = await db
      .delete(zipCodes)
      .where(eq(zipCodes.zipCode, zipCode.trim()))
      .returning({ id: zipCodes.id });
    return deleted.length > 0;
  }

  async count(): Promise<number> {
    await this.ensureTable();
    const [res] = await db.select({ count: sql<number>`COUNT(*)` }).from(zipCodes);
    return Number(res?.count || 0);
  }
}
