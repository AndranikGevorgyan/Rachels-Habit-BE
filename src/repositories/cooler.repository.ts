import { db } from '../db/connection';
import { coolers, Cooler } from '../entities';
import { eq, and } from 'drizzle-orm';
import { NotFoundError } from '../shared/errors/app-error';

export interface ICoolerRepository {
  create(customerId: string): Promise<Cooler>;
  findByCustomerId(customerId: string): Promise<Cooler[]>;
  findAll(filters: {
    status?: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP';
    customerId?: string;
  }): Promise<Cooler[]>;
  findById(id: string): Promise<Cooler | null>;
  updateStatus(id: string, status: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP'): Promise<Cooler>;
}

export class CoolerRepository implements ICoolerRepository {
  async create(customerId: string): Promise<Cooler> {
    const [cooler] = await db.insert(coolers).values({ customerId }).returning();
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
