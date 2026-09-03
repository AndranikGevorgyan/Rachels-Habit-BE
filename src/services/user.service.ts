/* eslint-disable @typescript-eslint/no-unused-vars */
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { User, UserWithRole } from '../entities/user.entity';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import bcrypt from 'bcryptjs';
import { RoleRepository } from '../repositories/role.repository';

export class UserService {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly roleRepository: RoleRepository,
  ) {}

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

  async getUserById(userId: string): Promise<UserWithRole> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    return user;
  }

  async createUser(
    userData: Partial<User> & { role?: string },
  ): Promise<Omit<UserWithRole, 'password'>> {
    if (userData.role === 'customer') {
      throw new BadRequestError(
        'Admin cannot create customers. Customers must register/login via social login.',
      );
    }
    if (userData.password) {
      userData.password = await bcrypt.hash(userData.password, 10);
    }

    let roleId = undefined;
    if (userData.role) {
      const roleRecord = await this.roleRepository.findByName(userData.role);
      if (!roleRecord) throw new BadRequestError('Invalid role');
      roleId = roleRecord.id;
    }

    const { role, ...dataToInsert } = userData;
    if (roleId) Object.assign(dataToInsert, { roleId });

    const newUser = await this.userRepository.create(dataToInsert);
    const { password, ...userWithoutPassword } = newUser;
    return userWithoutPassword as Omit<UserWithRole, 'password'>;
  }

  async updateUser(
    userId: string,
    updateData: Partial<User> & { role?: string },
  ): Promise<Omit<UserWithRole, 'password'>> {
    if (updateData.role === 'customer') {
      throw new BadRequestError('Admin cannot update user role to customer.');
    }

    let roleId = undefined;
    if (updateData.role) {
      const roleRecord = await this.roleRepository.findByName(updateData.role);
      if (!roleRecord) throw new BadRequestError('Invalid role');
      roleId = roleRecord.id;
    }

    const { role, ...dataToUpdate } = updateData;
    if (roleId) Object.assign(dataToUpdate, { roleId });

    const updatedUser = await this.userRepository.update(userId, dataToUpdate);
    const { password, ...userWithoutPassword } = updatedUser;
    return userWithoutPassword as Omit<UserWithRole, 'password'>;
  }

  async deleteUser(userId: string): Promise<boolean> {
    const deleted = await this.userRepository.delete(userId);
    if (!deleted) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    return deleted;
  }
}
