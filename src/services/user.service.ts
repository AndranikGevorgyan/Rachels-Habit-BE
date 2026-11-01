import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { User, UserWithRole, UserNotificationPreferences } from '../entities/user.entity';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import crypto from 'crypto';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { sanitizeUser } from '../helpers/user.helper';
import { PasswordService } from './password.service';
import { AdminAddUserInput, UpdateMyPasswordInput } from '../dtos/user.dto';

import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { ISubscriptionRepository } from '../interfaces/repositories/subscription.repository.interface';
import { ZipCodeService } from './zip_code.service';

export class UserService {
  private readonly passwordService: PasswordService;

  constructor(
    private readonly userRepository: IUserRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly orderRepository: IOrderRepository,
    private readonly subscriptionRepository?: ISubscriptionRepository,
    passwordService?: PasswordService,
    private readonly zipCodeService?: ZipCodeService,
  ) {
    this.passwordService = passwordService || new PasswordService();
  }

  async checkDeliveryMilestone(
    userId: string,
  ): Promise<{ hasReachedMilestone: boolean; deliveredCount: number }> {
    const deliveredCount = await this.orderRepository.countDeliveredOrdersByUserId(userId);
    return {
      hasReachedMilestone: deliveredCount >= 3,
      deliveredCount,
    };
  }

  async getUsers(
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
    return this.userRepository.findAll(page, limit, filters);
  }

  async getUserById(userId: string, expectedRole?: string): Promise<UserWithRole> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    if (expectedRole && user.role !== expectedRole) {
      throw new NotFoundError(`User with role ${expectedRole} not found`);
    }
    return user;
  }

  async createUser(
    userData: Partial<User> & { role?: string; roleId?: string },
  ): Promise<Omit<UserWithRole, 'password'>> {
    if (userData.role === 'customer') {
      throw new BadRequestError(
        'Admin cannot create customers. Customers must register/login via social login.',
      );
    }
    if (userData.password) {
      userData.password = await this.passwordService.hashPassword(userData.password);
    }

    let roleId = userData.roleId;
    if (!roleId && userData.role) {
      const roleRecord = await this.roleRepository.findByName(userData.role);
      if (!roleRecord) throw new BadRequestError('Invalid role');
      roleId = roleRecord.id;
    } else if (roleId) {
      const roleRecord = await this.roleRepository.findById(roleId);
      if (!roleRecord) throw new BadRequestError('Invalid role');
      if (roleRecord.name === 'customer') {
        throw new BadRequestError(
          'Admin cannot create customers. Customers must register/login via social login.',
        );
      }
    }

    const dataToInsert = { ...userData };
    delete dataToInsert.role;
    if (roleId) Object.assign(dataToInsert, { roleId });

    const newUser = await this.userRepository.create(dataToInsert);
    return sanitizeUser(newUser);
  }

  async adminAddUser(userData: AdminAddUserInput): Promise<Omit<UserWithRole, 'password'>> {
    const email =
      userData.email ||
      `pending-${crypto.randomBytes(6).toString('hex')}@placeholder.rachelshabit.com`;
    return this.createUser({
      ...userData,
      email,
    });
  }

  async updateMyPassword(userId: string, input: UpdateMyPasswordInput): Promise<void> {
    const user = await this.userRepository.findByIdOrThrow(userId);
    if (user.authProvider !== 'email' || !user.password) {
      throw new BadRequestError(
        `Cannot change password for an account using ${user.authProvider} login.`,
      );
    }

    const isMatch = await this.passwordService.comparePassword(
      input.currentPassword,
      user.password,
    );
    if (!isMatch) {
      throw new BadRequestError('Current password is incorrect');
    }

    if (input.currentPassword === input.newPassword) {
      throw new BadRequestError('New password must be different from current password');
    }

    const hashedPassword = await this.passwordService.hashPassword(input.newPassword);
    await this.userRepository.update(userId, { password: hashedPassword });
  }

  async updateUser(
    userId: string,
    updateData: Partial<User> & { role?: string; roleId?: string },
    expectedRole?: string,
  ): Promise<Omit<UserWithRole, 'password'>> {
    const user = await this.userRepository.findByIdOrThrow(userId);
    if (expectedRole && user.role !== expectedRole) {
      throw new NotFoundError(`User with role ${expectedRole} not found`);
    }

    let roleId: string | undefined = updateData.roleId;
    let roleName = user.role;

    if (!roleId && updateData.role) {
      const roleRecord = await this.roleRepository.findByName(updateData.role);
      if (!roleRecord) throw new BadRequestError('Invalid role specified');
      if (roleRecord.name === 'customer') {
        throw new BadRequestError('Cannot update user to customer role.');
      }
      roleId = roleRecord.id;
      roleName = roleRecord.name;
    } else if (roleId) {
      const roleRecord = await this.roleRepository.findById(roleId);
      if (!roleRecord) throw new BadRequestError('Invalid roleId specified');
      if (roleRecord.name === 'customer') {
        throw new BadRequestError('Cannot update user to customer role.');
      }
      roleName = roleRecord.name;
    }

    const dataToUpdate = { ...updateData };
    delete dataToUpdate.role;

    if (roleName === 'customer' && dataToUpdate.zipCode !== undefined && this.zipCodeService) {
      await this.zipCodeService.validateDeliveryZipCode(dataToUpdate.zipCode);
    }

    if (dataToUpdate.password) {
      dataToUpdate.password = await this.passwordService.hashPassword(dataToUpdate.password);
    }

    if (roleId && roleId !== user.roleId) {
      dataToUpdate.roleId = roleId;
      dataToUpdate.userCode = this.userRepository.generateUserCode(roleName);
    }

    const updatedUser = await this.userRepository.update(userId, dataToUpdate);
    return sanitizeUser(updatedUser);
  }

  async deactivateUser(userId: string, expectedRole?: string): Promise<boolean> {
    if (expectedRole) {
      const user = await this.userRepository.findByIdOrThrow(userId);
      if (user.role !== expectedRole) {
        throw new NotFoundError(`User with role ${expectedRole} not found`);
      }
    }
    const deactivated = await this.userRepository.deactivate(userId);
    if (!deactivated) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    return deactivated;
  }
  async updateUserPermissions(userId: string, permissions: string[]): Promise<UserWithRole | null> {
    await this.userRepository.findByIdOrThrow(userId);
    return await this.userRepository.updatePersonalPermissions(userId, permissions);
  }

  async deleteMe(userId: string, password?: string): Promise<boolean> {
    const user = await this.userRepository.findByIdOrThrow(userId);

    if (user.authProvider === 'email') {
      if (!password) {
        throw new BadRequestError('Password is required to delete an email-registered account');
      }
      if (!user.password) {
        throw new BadRequestError('Account does not have a password set');
      }
      const isMatch = await this.passwordService.comparePassword(password, user.password);
      if (!isMatch) {
        throw new BadRequestError('Invalid password');
      }
    }

    const hasActiveOrders = await this.orderRepository.hasActiveOrdersByUserId(userId);
    if (hasActiveOrders) {
      throw new BadRequestError(
        'Cannot delete account while you have active orders in progress. Please wait for delivery or cancel pending orders first.',
      );
    }

    if (this.subscriptionRepository) {
      const activeSub = await this.subscriptionRepository.findActiveByUserId(userId);
      if (activeSub) {
        await this.subscriptionRepository.updateStatus(activeSub.id, 'cancelled');
      }
    }

    const scheduled = await this.userRepository.scheduleDeletion(userId);
    if (!scheduled) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    return scheduled;
  }

  async purgeExpiredDeletedUsers(retentionDays = 30): Promise<number> {
    return this.userRepository.purgeExpiredDeletedUsers(retentionDays);
  }

  async getNotificationSettings(userId: string): Promise<UserNotificationPreferences> {
    const user = await this.userRepository.findByIdOrThrow(userId);
    const defaults: UserNotificationPreferences = {
      orderUpdates: true,
      deliveryReminders: true,
      subscriptionAlerts: true,
      promotions: true,
      pushEnabled: true,
    };
    return { ...defaults, ...(user.notificationPreferences || {}) };
  }

  async updateNotificationSettings(
    userId: string,
    preferences: UserNotificationPreferences,
  ): Promise<UserNotificationPreferences> {
    const user = await this.userRepository.findByIdOrThrow(userId);
    const existing = user.notificationPreferences || {
      orderUpdates: true,
      deliveryReminders: true,
      subscriptionAlerts: true,
      promotions: true,
      pushEnabled: true,
    };
    const updated = { ...existing, ...preferences };
    await this.userRepository.update(userId, { notificationPreferences: updated });
    return updated;
  }
}
