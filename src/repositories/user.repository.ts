import { db } from '../db/connection';
import { users, User } from '../entities/user.entity';
import { eq, and, desc, count } from 'drizzle-orm';
import { NotFoundError } from '../shared/errors/app-error';

export interface IUserRepository {
  findAll(
    page: number,
    limit: number,
    filters: { role?: string; isBlocked?: boolean; status?: string },
  ): Promise<{ data: User[]; total: number }>;
  findById(userId: string): Promise<User | null>;
  create(userData: Partial<User>): Promise<User>;
  update(userId: string, updateData: Partial<User>): Promise<User>;
}

export class UserRepository implements IUserRepository {
  async findAll(
    page: number,
    limit: number,
    filters: { role?: string; isBlocked?: boolean; status?: string },
  ): Promise<{ data: User[]; total: number }> {
    const conditions = [];
    if (filters.role) conditions.push(eq(users.role, filters.role as any));
    if (filters.isBlocked !== undefined) conditions.push(eq(users.isBlocked, filters.isBlocked));
    if (filters.status) conditions.push(eq(users.status, filters.status));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalCount] = await db
      .select({ count: count() })
      .from(users)
      .where(whereClause);

    const data = await db
      .select()
      .from(users)
      .where(whereClause)
      .limit(limit)
      .offset((page - 1) * limit)
      .orderBy(desc(users.createdAt));

    return {
      data,
      total: totalCount.count,
    };
  }

  async findById(userId: string): Promise<User | null> {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return user || null;
  }

  async create(userData: Partial<User>): Promise<User> {
    const [newUser] = await db.insert(users).values(userData as any).returning();
    return newUser;
  }

  async update(userId: string, updateData: Partial<User>): Promise<User> {
    const [updatedUser] = await db
      .update(users)
      .set({ ...updateData, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();

    if (!updatedUser) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    return updatedUser;
  }
}
