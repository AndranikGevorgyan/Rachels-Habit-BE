import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { sources, Source, NewSource } from '../entities';
import { eq, ilike, and } from 'drizzle-orm';
import { ISourceRepository } from '../interfaces/repositories/source.repository.interface';

export class SourceRepository implements ISourceRepository {
  async findAll(filters?: { search?: string; distributorId?: string }): Promise<Source[]> {
    const conditions = [];

    if (filters?.search) {
      conditions.push(ilike(sources.name, `%${filters.search}%`));
    }
    if (filters?.distributorId) {
      conditions.push(eq(sources.distributorId, filters.distributorId));
    }

    const query = db.select().from(sources);

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    return query;
  }

  async findById(id: string): Promise<Source | null> {
    const result = await db.select().from(sources).where(eq(sources.id, id)).limit(1);
    return result[0] || null;
  }
  async findByIdOrThrow(id: string): Promise<Source> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }


  async create(data: NewSource): Promise<Source> {
    const [created] = await db.insert(sources).values(data).returning();
    return created;
  }

  async update(id: string, data: Partial<Source>): Promise<Source | null> {
    const [updated] = await db
      .update(sources)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(sources.id, id))
      .returning();
    return updated || null;
  }

  async delete(id: string): Promise<void> {
    await db.delete(sources).where(eq(sources.id, id));
  }
}
