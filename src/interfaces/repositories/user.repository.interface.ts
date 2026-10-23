import { User } from '../../entities/user.entity';
import { UserWithRole } from './auth.repository.interface';

export interface IUserRepository {
  findAll(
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
  ): Promise<{ data: UserWithRole[]; total: number }>;
  findById(userId: string): Promise<UserWithRole | null>;
  findByIdOrThrow(userId: string): Promise<UserWithRole>;
  getAllPushTokens(): Promise<string[]>;
  getAllUserIds(): Promise<string[]>;
  getAllCustomerIds(): Promise<string[]>;
  create(userData: Partial<User>): Promise<UserWithRole>;
  update(userId: string, updateData: Partial<User>): Promise<UserWithRole>;
  deactivate(userId: string): Promise<boolean>;
  scheduleDeletion(userId: string): Promise<boolean>;
  purgeExpiredDeletedUsers(retentionDays?: number): Promise<number>;
  generateUserCode(roleName: string): string;
  updatePersonalPermissions(userId: string, permissions: string[]): Promise<UserWithRole>;
}
