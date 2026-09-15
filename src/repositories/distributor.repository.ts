import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { distributors, Distributor, NewDistributor } from '../entities';
import { eq, ilike, and } from 'drizzle-orm';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';

export class DistributorRepository implements IDistributorRepository {
  async findAll(filters?: { search?: string }): Promise<Distributor[]> {
    const conditions = [];

    if (filters?.search) {
      conditions.push(ilike(distributors.name, `%${filters.search}%`));
    }

    const query = db.select().from(distributors);

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    return query;
  }

  async findById(id: string): Promise<Distributor | null> {
    const result = await db.select().from(distributors).where(eq(distributors.id, id)).limit(1);
    return result[0] || null;
  }
  async findByIdOrThrow(id: string): Promise<Distributor> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }


  async create(data: NewDistributor): Promise<Distributor> {
    const [created] = await db.insert(distributors).values(data).returning();
    return created;
  }

  async update(id: string, data: Partial<Distributor>): Promise<Distributor | null> {
    const [updated] = await db
      .update(distributors)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(distributors.id, id))
      .returning();
    return updated || null;
  }

  async delete(id: string): Promise<void> {
    await db.delete(distributors).where(eq(distributors.id, id));
  }
}
