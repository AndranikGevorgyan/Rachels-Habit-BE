import { db } from '../db/connection';
import { roles, Role, NewRole } from '../entities/role.entity';
import { eq } from 'drizzle-orm';
import { NotFoundError } from '../shared/errors/app-error';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';

export class RoleRepository implements IRoleRepository {
  async findByName(name: string): Promise<Role | null> {
    const [role] = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
    return role || null;
  }

  async findByCode(code: string): Promise<Role | null> {
    const [role] = await db.select().from(roles).where(eq(roles.roleCode, code)).limit(1);
    return role || null;
  }

  async findById(id: string): Promise<Role | null> {
    const [role] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
    return role || null;
  }
  async findByIdOrThrow(id: string): Promise<Role> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }

  async findAll(
    page: number,
    limit: number,
    filters: { search?: string; roleId?: string; roleCode?: string; includeCustomer?: boolean },
  ): Promise<{ data: Record<string, unknown>[]; total: number }> {
    const { users } = await import('../entities/user.entity');
    const { ilike, eq, inArray, count, ne, and, or } = await import('drizzle-orm');

    let baseQuery = db.select().from(roles).$dynamic();
    let countQuery = db.select({ count: count() }).from(roles).$dynamic();

    const conditions = [];

    if (!filters.includeCustomer) {
      conditions.push(ne(roles.name, 'customer'));
    }

    if (filters.roleId) {
      conditions.push(eq(roles.id, filters.roleId));
    }

    if (filters.roleCode) {
      conditions.push(ilike(roles.roleCode, `%${filters.roleCode.trim()}%`));
    }

    if (filters.search) {
      const searchPattern = `%${filters.search.trim()}%`;
      const searchCondition = or(
        ilike(roles.name, searchPattern),
        ilike(roles.roleCode, searchPattern),
      );
      if (searchCondition) conditions.push(searchCondition);
    }

    if (conditions.length > 0) {
      baseQuery = baseQuery.where(and(...conditions));
      countQuery = countQuery.where(and(...conditions));
    }

    const [totalResult] = await countQuery;
    const total = Number(totalResult?.count || 0);

    const rolesData = await baseQuery.limit(limit).offset((page - 1) * limit);

    if (rolesData.length === 0) {
      return { data: [], total: 0 };
    }

    const roleIds = rolesData.map((r) => r.id);
    const assignedUsers = await db
      .select({
        id: users.id,
        userCode: users.userCode,
        name: users.name,
        email: users.email,
        phoneNumber: users.phoneNumber,
        isBlocked: users.isBlocked,
        roleId: users.roleId,
      })
      .from(users)
      .where(inArray(users.roleId, roleIds));

    const data = rolesData.map((role) => ({
      ...role,
      users: assignedUsers
        .filter((u) => u.roleId === role.id)
        .map(({ roleId: _roleId, ...rest }) => rest),
    }));

    return {
      data,
      total,
    };
  }

  async create(roleData: NewRole): Promise<Role> {
    const [newRole] = await db.insert(roles).values(roleData).returning();
    return newRole;
  }

  async update(id: string, updateData: Partial<NewRole>): Promise<Role> {
    const [updatedRole] = await db
      .update(roles)
      .set({ ...updateData, updatedAt: new Date() })
      .where(eq(roles.id, id))
      .returning();

    if (!updatedRole) {
      throw new NotFoundError(`Role with ID ${id} not found`);
    }
    return updatedRole;
  }

  async delete(id: string): Promise<void> {
    const [deleted] = await db.delete(roles).where(eq(roles.id, id)).returning();
    if (!deleted) {
      throw new NotFoundError(`Role with ID ${id} not found`);
    }
  }
}
