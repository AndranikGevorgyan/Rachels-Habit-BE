import { IUserRepository } from '../repositories/user.repository';
import { User } from '../entities/user.entity';
import { NotFoundError } from '../shared/errors/app-error';
import bcrypt from 'bcryptjs';

export class UserService {
  constructor(private readonly userRepository: IUserRepository) {}

  async getUsers(
    page: number,
    limit: number,
    filters: { role?: string; isBlocked?: boolean; status?: string },
  ): Promise<{ data: User[]; total: number }> {
    return this.userRepository.findAll(page, limit, filters);
  }

  async getUserById(userId: string): Promise<User> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError(`User with ID ${userId} not found`);
    }
    return user;
  }

  async createUser(userData: Partial<User>): Promise<Omit<User, 'password'>> {
    if (userData.password) {
      userData.password = await bcrypt.hash(userData.password, 10);
    }
    const newUser = await this.userRepository.create(userData);
    const { password, ...userWithoutPassword } = newUser;
    return userWithoutPassword as Omit<User, 'password'>;
  }

  async updateUser(userId: string, updateData: Partial<User>): Promise<Omit<User, 'password'>> {
    const updatedUser = await this.userRepository.update(userId, updateData);
    const { password, ...userWithoutPassword } = updatedUser;
    return userWithoutPassword as Omit<User, 'password'>;
  }
}
