/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from '../db/connection';
import { users, User, UserWithRole } from '../entities/user.entity';
import { roles } from '../entities/role.entity';
import { eq, and, desc, count } from 'drizzle-orm';
import { NotFoundError } from '../shared/errors/app-error';

export interface IUserRepository {
  findAll(
    page: number,
    limit: number,
    filters: { role?: string; roleId?: string; isBlocked?: boolean; status?: string },
  ): Promise<{ data: UserWithRole[]; total: number }>;
  findById(userId: string): Promise<UserWithRole | null>;
  create(userData: Partial<User>): Promise<UserWithRole>;
  update(userId: string, updateData: Partial<User>): Promise<UserWithRole>;
}

export class UserRepository implements IUserRepository {
  async findAll(
    page: number,
    limit: number,
    filters: { role?: string; roleId?: string; isBlocked?: boolean; status?: string },
  ): Promise<{ data: UserWithRole[]; total: number }> {
    const conditions = [];
    if (filters.role) conditions.push(eq(roles.name, filters.role));
    if (filters.roleId) conditions.push(eq(users.roleId, filters.roleId));
    if (filters.isBlocked !== undefined) conditions.push(eq(users.isBlocked, filters.isBlocked));
    if (filters.status) conditions.push(eq(users.status, filters.status));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalCount] = await db
      .select({ count: count() })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(whereClause);

    const data = await db
      .select({
        user: users,
        roleName: roles.name,
        permissions: roles.permissions,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(whereClause)
      .limit(limit)
      .offset((page - 1) * limit)
      .orderBy(desc(users.createdAt));

    return {
      data: data.map((d) => ({ ...d.user, role: d.roleName, permissions: d.permissions })),
      total: totalCount.count,
    };
  }

  async findById(userId: string): Promise<UserWithRole | null> {
    const [record] = await db
      .select({
        user: users,
        roleName: roles.name,
        permissions: roles.permissions,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, userId))
      .limit(1);

    if (!record) return null;
    return { ...record.user, role: record.roleName, permissions: record.permissions };
  }

  async create(userData: Partial<User>): Promise<UserWithRole> {
    const [newUser] = await db
      .insert(users)
      .values(userData as any)
      .returning();
    const [role] = await db.select().from(roles).where(eq(roles.id, newUser.roleId)).limit(1);
    return { ...newUser, role: role.name, permissions: role.permissions };
  }

  async update(userId: string, updateData: Partial<User>): Promise<UserWithRole> {
    const [updatedUser] = await db
      .update(users)
      .set({ ...updateData, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();

    if (!updatedUser) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    const [role] = await db.select().from(roles).where(eq(roles.id, updatedUser.roleId)).limit(1);
    return { ...updatedUser, role: role.name, permissions: role.permissions };
  }
}
