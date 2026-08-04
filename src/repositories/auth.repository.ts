import { db } from '../db/connection';
import { users, User, NewUser } from '../entities/user.entity';
import { roles } from '../entities/role.entity';
import { eq } from 'drizzle-orm';

export interface UserWithRole extends User {
  role: string;
  permissions: string[];
}

export interface IUserRepository {
  findByEmail(email: string): Promise<UserWithRole | null>;
  findById(userId: string): Promise<UserWithRole | null>;
  create(user: NewUser): Promise<UserWithRole>;
  updatePassword(userId: string, hashedPassword: string): Promise<void>;
}

export class UserRepository implements IUserRepository {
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
    return { ...record.user, role: record.roleName, permissions: record.permissions };
  }

  async create(user: NewUser): Promise<UserWithRole> {
    const [newUser] = await db.insert(users).values(user).returning();
    const [role] = await db.select().from(roles).where(eq(roles.id, newUser.roleId)).limit(1);
    return { ...newUser, role: role.name, permissions: role.permissions };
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

  async updatePassword(userId: string, hashedPassword: string): Promise<void> {
    await db
      .update(users)
      .set({ password: hashedPassword, updatedAt: new Date() })
      .where(eq(users.id, userId));
  }
}
