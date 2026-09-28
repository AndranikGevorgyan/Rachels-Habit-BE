import { db } from '../db/connection';
import { users, User, UserWithRole, NewUser } from '../entities/user.entity';
import { roles } from '../entities/role.entity';
import { eq, and, or, ilike, desc, count } from 'drizzle-orm';
import { NotFoundError } from '../shared/errors/app-error';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import crypto from 'crypto';

export class UserRepository implements IUserRepository {
  async findAll(
    page: number,
    limit: number,
    filters: {
      role?: string;
      roleId?: string;
      isBlocked?: boolean;
      status?: string;
      search?: string;
      location?: string;
      distributorId?: string;
    },
  ): Promise<{ data: UserWithRole[]; total: number }> {
    const conditions = [];
    if (filters.role) conditions.push(eq(roles.name, filters.role));
    if (filters.roleId) conditions.push(eq(users.roleId, filters.roleId));
    if (filters.isBlocked !== undefined) conditions.push(eq(users.isBlocked, filters.isBlocked));
    if (filters.status) conditions.push(eq(users.status, filters.status));

    // New filters for Module 2: Source Setup / Distributor Setup
    if (filters.distributorId) conditions.push(eq(users.distributorId, filters.distributorId));
    if (filters.search) {
      const searchPattern = `%${filters.search}%`;
      conditions.push(or(ilike(users.name, searchPattern), ilike(users.email, searchPattern)));
    }
    if (filters.location) {
      const locationPattern = `%${filters.location}%`;
      conditions.push(
        or(
          ilike(users.city, locationPattern),
          ilike(users.state, locationPattern),
          ilike(users.address, locationPattern),
        ),
      );
    }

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

  async getAllPushTokens(): Promise<string[]> {
    const allUsers = await db.select({ pushToken: users.pushToken }).from(users);
    return allUsers
      .map((u) => u.pushToken)
      .filter((token): token is string => token !== null && token !== '');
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
  async findByIdOrThrow(userId: string): Promise<UserWithRole> {
    const record = await this.findById(userId);
    if (!record) throw new NotFoundError(`Record with ID ${userId} not found`);
    return record;
  }

  async create(userData: NewUser): Promise<UserWithRole> {
    const customerCode = `CUS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const [newUser] = await db
      .insert(users)
      .values({ ...userData, customerCode })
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

  async deactivate(userId: string): Promise<boolean> {
    const [deletedUser] = await db
      .update(users)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return !!deletedUser;
  }
}
