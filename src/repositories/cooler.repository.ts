import { db } from '../db/connection';
import { coolers, Cooler } from '../entities';
import { eq, and, ilike } from 'drizzle-orm';
import { NotFoundError } from '../shared/errors/app-error';

import { ICoolerRepository } from '../interfaces/repositories/cooler.repository.interface';

export class CoolerRepository implements ICoolerRepository {
  async create(customerId: string, coolerCode: string): Promise<Cooler> {
    const [cooler] = await db.insert(coolers).values({ customerId, coolerCode }).returning();
    return cooler;
  }

  async findByCustomerId(customerId: string): Promise<Cooler[]> {
    return db.select().from(coolers).where(eq(coolers.customerId, customerId));
  }

  async findAll(filters: {
    status?: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP';
    customerId?: string;
  }): Promise<Cooler[]> {
    const conditions = [];
    if (filters.status) {
      conditions.push(eq(coolers.status, filters.status));
    }
    if (filters.customerId) {
      conditions.push(eq(coolers.customerId, filters.customerId));
    }

    if (conditions.length > 0) {
      return db
        .select()
        .from(coolers)
        .where(and(...conditions));
    }

    return db.select().from(coolers);
  }

  async findById(id: string): Promise<Cooler | null> {
    const [cooler] = await db.select().from(coolers).where(eq(coolers.id, id)).limit(1);
    return cooler || null;
  }

  /** Looks up a cooler by its human-readable coolerCode (case-insensitive, trimmed). */
  async findByCode(coolerCode: string): Promise<Cooler | null> {
    const trimmed = coolerCode.trim();
    if (!trimmed) return null;
    const [cooler] = await db
      .select()
      .from(coolers)
      .where(ilike(coolers.coolerCode, trimmed))
      .limit(1);
    return cooler || null;
  }

  async findByIdOrThrow(id: string): Promise<Cooler> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }

  async updateStatus(
    id: string,
    status: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP',
  ): Promise<Cooler> {
    const [updated] = await db
      .update(coolers)
      .set({ status, updatedAt: new Date() })
      .where(eq(coolers.id, id))
      .returning();

    if (!updated) {
      throw new NotFoundError(`Cooler with ID ${id} not found`);
    }

    return updated;
  }
}
