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

  async findById(id: string): Promise<Role | null> {
    const [role] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
    return role || null;
  }
  async findByIdOrThrow(id: string): Promise<Role> {
    const record = await this.findById(id);
    if (!record) throw new NotFoundError(`Record with ID ${id} not found`);
    return record;
  }

  async findRoleUsers(
    page: number,
    limit: number,
    filters: { search?: string; roleId?: string },
  ): Promise<{ data: Record<string, unknown>[]; total: number }> {
    const { users } = await import('../entities/user.entity');
    const { ilike, or, and, count } = await import('drizzle-orm');

    const conditions = [];

    if (filters.roleId) {
      conditions.push(eq(roles.id, filters.roleId));
    }
    if (filters.search) {
      const searchPattern = `%${filters.search}%`;
      conditions.push(or(ilike(users.name, searchPattern), ilike(users.email, searchPattern)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalCount] = await db
      .select({ count: count() })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(whereClause);

    const data = await db
      .select({
        roleId: roles.id,
        roleCode: roles.roleCode,
        roleName: roles.name,
        user: {
          name: users.name,
          email: users.email,
          phone: users.phoneNumber,
        },
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(whereClause)
      .limit(limit)
      .offset((page - 1) * limit);

    return {
      data,
      total: Number(totalCount?.count || 0),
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
