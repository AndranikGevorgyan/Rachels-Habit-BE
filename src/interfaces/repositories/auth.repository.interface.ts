import { User, NewUser } from '../../entities/user.entity';

export interface UserWithRole extends User {
  role: string;
  permissions: string[];
}

export interface IAuthRepository {
  findByEmail(email: string): Promise<UserWithRole | null>;
  findById(userId: string): Promise<UserWithRole | null>;
  findByIdOrThrow(userId: string): Promise<UserWithRole>;
  create(user: NewUser): Promise<UserWithRole>;
  updatePassword(userId: string, hashedPassword: string): Promise<void>;
  updateStatus(userId: string, status: string): Promise<void>;
  restoreUser(userId: string): Promise<void>;
}
