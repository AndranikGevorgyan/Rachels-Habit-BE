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


  async findAll(): Promise<Role[]> {
    return await db.select().from(roles);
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
