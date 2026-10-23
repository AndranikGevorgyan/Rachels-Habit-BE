import { NotFoundError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { users, NewUser } from '../entities/user.entity';
import { roles } from '../entities/role.entity';
import { eq } from 'drizzle-orm';
import crypto from 'crypto';
import {
  IAuthRepository,
  UserWithRole,
} from '../interfaces/repositories/auth.repository.interface';

export class AuthRepository implements IAuthRepository {
  async findByEmail(email: string): Promise<UserWithRole | null> {
    const [record] = await db
      .select({
        user: users,
        roleName: roles.name,
        permissions: roles.permissions,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.email, email))
      .limit(1);

    if (!record) return null;
    const mergedPermissions = Array.from(
      new Set([...record.permissions, ...(record.user.personalPermissions || [])]),
    );
    return { ...record.user, role: record.roleName, permissions: mergedPermissions };
  }

  async create(user: NewUser): Promise<UserWithRole> {
    const userCode = `CUS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const [newUser] = await db
      .insert(users)
      .values({ ...user, userCode })
      .returning();
    const [role] = await db.select().from(roles).where(eq(roles.id, newUser.roleId)).limit(1);
    const mergedPermissions = Array.from(
      new Set([...role.permissions, ...(newUser.personalPermissions || [])]),
    );
    return { ...newUser, role: role.name, permissions: mergedPermissions };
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
    const mergedPermissions = Array.from(
      new Set([...record.permissions, ...(record.user.personalPermissions || [])]),
    );
    return { ...record.user, role: record.roleName, permissions: mergedPermissions };
  }
  async findByIdOrThrow(userId: string): Promise<UserWithRole> {
    const record = await this.findById(userId);
    if (!record) throw new NotFoundError(`Record with ID ${userId} not found`);
    return record;
  }

  async updatePassword(userId: string, hashedPassword: string): Promise<void> {
    await db
      .update(users)
      .set({ password: hashedPassword, updatedAt: new Date() })
      .where(eq(users.id, userId));
  }

  async updateStatus(userId: string, status: string): Promise<void> {
    await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, userId));
  }

  async restoreUser(userId: string): Promise<void> {
    await db
      .update(users)
      .set({ status: 'regular', deletedAt: null, updatedAt: new Date() })
      .where(eq(users.id, userId));
  }
}
