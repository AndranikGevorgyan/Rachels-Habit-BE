import { db } from '../db/connection';
import { users, User, UserWithRole, NewUser } from '../entities/user.entity';
import { roles } from '../entities/role.entity';
import { eq, and, or, ilike, desc, count, sql, lte, inArray, notInArray } from 'drizzle-orm';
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
      userCode?: string;
      customerCode?: string;
      location?: string;
      distributorId?: string;
    },
  ): Promise<{ data: UserWithRole[]; total: number }> {
    const conditions = [];
    if (filters.role) conditions.push(eq(roles.name, filters.role));
    if (filters.roleId) conditions.push(eq(users.roleId, filters.roleId));
    if (filters.isBlocked !== undefined) {
      conditions.push(eq(users.isBlocked, filters.isBlocked));
    } else {
      conditions.push(eq(users.isBlocked, false)); // Exclude blocked users by default
    }
    if (filters.status) {
      if (filters.status === 'active') {
        conditions.push(inArray(users.status, ['regular', 'active']));
      } else {
        conditions.push(eq(users.status, filters.status));
      }
    } else {
      conditions.push(notInArray(users.status, ['deleted', 'pending_deletion']));
    }

    // New filters for Module 2: Source Setup / Distributor Setup
    if (filters.distributorId) conditions.push(eq(users.distributorId, filters.distributorId));
    if (filters.search) {
      const searchPattern = `%${filters.search.trim()}%`;
      const searchCondition = or(
        ilike(users.name, searchPattern),
        ilike(users.email, searchPattern),
        ilike(users.userCode, searchPattern),
        ilike(users.phoneNumber, searchPattern),
      );
      if (searchCondition) conditions.push(searchCondition);
    }
    const effectiveUserCode = filters.userCode || filters.customerCode;
    if (effectiveUserCode) {
      conditions.push(ilike(users.userCode, `%${effectiveUserCode.trim()}%`));
    }
    if (filters.location) {
      const locationPattern = `%${filters.location}%`;
      const locCondition = or(
        ilike(users.city, locationPattern),
        ilike(users.state, locationPattern),
        ilike(users.address, locationPattern),
      );
      if (locCondition) conditions.push(locCondition);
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

    const userIds = data.map((d) => d.user.id);

    const latestOrders: Record<
      string,
      {
        lastOrderDate: Date | null;
        deliveryDate: Date | null;
        orderCount: number;
        totalAmount: number;
        packerActiveOrderCount: number;
      }
    > = {};

    if (userIds.length > 0) {
      const ordersRes = await db.execute(sql`
        SELECT 
          ou.user_id as "userId",
          MAX(o.created_at) as "lastOrderDate",
          (
             SELECT o2.delivery_date 
             FROM orders o2 
             JOIN order_users ou2 ON ou2.order_id = o2.id 
             WHERE ou2.user_id = ou.user_id 
               AND o2.status != 'cancelled'
             ORDER BY o2.created_at DESC LIMIT 1
          ) as "deliveryDate",
          COUNT(CASE WHEN o.payment_status = 'paid' AND o.type = 'standard' THEN o.id ELSE NULL END) as "orderCount",
          COALESCE(SUM(CASE WHEN o.payment_status = 'paid' AND o.type = 'standard' THEN o.total_price ELSE 0 END), 0) as "totalAmount"
        FROM order_users ou
        JOIN orders o ON ou.order_id = o.id
        WHERE ou.user_id IN ${sql`(${sql.join(userIds, sql`, `)})`}
          AND o.status != 'cancelled'
        GROUP BY ou.user_id
      `);

      for (const row of ordersRes.rows) {
        latestOrders[row.userId as string] = {
          lastOrderDate: row.lastOrderDate as Date,
          deliveryDate: row.deliveryDate as Date,
          orderCount: Number(row.orderCount) || 0,
          totalAmount: Number(row.totalAmount) || 0,
          packerActiveOrderCount: 0,
        };
      }
    }

    // New: Calculate active packer orders (not loaded yet)
    if (userIds.length > 0) {
      const packerRes = await db.execute(sql`
        SELECT packer_id as "packerId", COUNT(id) as "activeCount"
        FROM orders
        WHERE packer_id IN ${sql`(${sql.join(userIds, sql`, `)})`}
          AND status NOT IN ('loaded', 'on_route', 'delivered', 'archived', 'cancelled')
        GROUP BY packer_id
      `);

      for (const row of packerRes.rows) {
        if (latestOrders[row.packerId as string]) {
          latestOrders[row.packerId as string].packerActiveOrderCount =
            Number(row.activeCount) || 0;
        } else {
          latestOrders[row.packerId as string] = {
            lastOrderDate: null,
            deliveryDate: null,
            orderCount: 0,
            totalAmount: 0,
            packerActiveOrderCount: Number(row.activeCount) || 0,
          };
        }
      }
    }

    return {
      data: data.map((d) => {
        return {
          ...d.user,
          customerCode: d.user.userCode,
          password: null,
          role: d.roleName,
          permissions: Array.from(
            new Set([...d.permissions, ...(d.user.personalPermissions || [])]),
          ),
          lastOrderDate: latestOrders[d.user.id]?.lastOrderDate || null,
          deliveryDate: latestOrders[d.user.id]?.deliveryDate || null,
          orderCount: latestOrders[d.user.id]?.orderCount || 0,
          packerActiveOrderCount: latestOrders[d.user.id]?.packerActiveOrderCount || 0,
          totalAmount: latestOrders[d.user.id]?.totalAmount || 0,
        };
      }),
      total: totalCount.count,
    };
  }

  async getAllPushTokens(): Promise<string[]> {
    const customerUsers = await db
      .select({ pushToken: users.pushToken })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(and(eq(roles.name, 'customer'), eq(users.isBlocked, false)));
    return customerUsers
      .map((u) => u.pushToken)
      .filter((token): token is string => token !== null && token !== '');
  }

  async getAllUserIds(): Promise<string[]> {
    return this.getAllCustomerIds();
  }

  async getAllCustomerIds(): Promise<string[]> {
    const customers = await db
      .select({ id: users.id })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(and(eq(roles.name, 'customer'), eq(users.isBlocked, false)));
    return customers.map((u) => u.id);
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
    return {
      ...record.user,
      customerCode: record.user.userCode,
      role: record.roleName,
      permissions: Array.from(
        new Set([...record.permissions, ...(record.user.personalPermissions || [])]),
      ),
    };
  }
  async findByIdOrThrow(userId: string): Promise<UserWithRole> {
    const record = await this.findById(userId);
    if (!record) throw new NotFoundError(`Record with ID ${userId} not found`);
    return record;
  }

  generateUserCode(roleName: string): string {
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    let prefix = 'USR';
    if (roleName === 'customer') prefix = 'CUS';
    else if (roleName === 'admin') prefix = 'ADM';
    else if (roleName === 'packer') prefix = 'PCK';
    else if (roleName === 'warehouse') prefix = 'WHS';
    else if (roleName === 'driver') prefix = 'DRV';
    else if (roleName === 'distributor') prefix = 'DST';
    return `${prefix}-${randomHex}`;
  }

  async create(userData: NewUser): Promise<UserWithRole> {
    const [role] = await db.select().from(roles).where(eq(roles.id, userData.roleId)).limit(1);

    const userCode = this.generateUserCode(role?.name || 'customer');

    const [newUser] = await db
      .insert(users)
      .values({ ...userData, userCode })
      .returning();

    return {
      ...newUser,
      customerCode: newUser.userCode,
      role: role.name,
      permissions: Array.from(
        new Set([...role.permissions, ...(newUser.personalPermissions || [])]),
      ),
    };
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
    return {
      ...updatedUser,
      customerCode: updatedUser.userCode,
      role: role.name,
      permissions: Array.from(
        new Set([...role.permissions, ...(updatedUser.personalPermissions || [])]),
      ),
    };
  }

  async deactivate(userId: string): Promise<boolean> {
    const [deletedUser] = await db
      .update(users)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return !!deletedUser;
  }

  async scheduleDeletion(userId: string): Promise<boolean> {
    const [deletedUser] = await db
      .update(users)
      .set({
        status: 'pending_deletion',
        deletedAt: new Date(),
        pushToken: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();
    return !!deletedUser;
  }

  async purgeExpiredDeletedUsers(retentionDays = 30): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

    const expiredUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.status, 'pending_deletion'), lte(users.deletedAt, cutoffDate)));

    if (expiredUsers.length === 0) return 0;

    for (const expUser of expiredUsers) {
      const scrambledEmail = `deleted_${expUser.id.replace(/-/g, '')}@deleted.rachelshabit.com`;
      await db
        .update(users)
        .set({
          email: scrambledEmail,
          name: 'Deleted Customer',
          firstName: 'Deleted',
          lastName: 'Customer',
          phoneNumber: null,
          address: null,
          aptUnit: null,
          city: null,
          state: null,
          zipCode: null,
          password: null,
          providerId: null,
          pushToken: null,
          notificationPreferences: null,
          status: 'deleted',
          updatedAt: new Date(),
        })
        .where(eq(users.id, expUser.id));
    }

    return expiredUsers.length;
  }

  async updatePersonalPermissions(userId: string, permissions: string[]): Promise<UserWithRole> {
    const [updatedUser] = await db
      .update(users)
      .set({ personalPermissions: permissions, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();

    if (!updatedUser) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    const [role] = await db.select().from(roles).where(eq(roles.id, updatedUser.roleId)).limit(1);
    return {
      ...updatedUser,
      customerCode: updatedUser.userCode,
      role: role.name,
      permissions: Array.from(
        new Set([...role.permissions, ...(updatedUser.personalPermissions || [])]),
      ),
    };
  }
}
