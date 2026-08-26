import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { IUserRepository } from '../repositories/auth.repository';
import {
  RegisterInput,
  LoginInput,
  SocialLoginInput,
  ForgotPasswordInput,
  ResetPasswordInput,
} from '../dtos/auth.dto';
import {
  ConflictError,
  UnauthorizedError,
  BadRequestError,
  NotFoundError,
} from '../shared/errors/app-error';
import { redisClient } from '../db/redis';
import { EmailService } from './email.service';

import { UserWithRole } from '../repositories/auth.repository';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { env } from '../config/env';

interface AuthResponse {
  user: Omit<UserWithRole, 'password'>;
  token: string;
}

export class AuthService {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly emailService: EmailService,
  ) {}

  private generateToken(user: UserWithRole): string {
    return jwt.sign(
      { id: user.id, email: user.email, role: user.role, permissions: user.permissions },
      env.JWT_SECRET,
      {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expiresIn: env.JWT_EXPIRES_IN as any,
      },
    );
  }

  private sanitizeUser(user: UserWithRole): Omit<UserWithRole, 'password'> {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...userWithoutPassword } = user;
    return userWithoutPassword;
  }

  async register(input: RegisterInput): Promise<AuthResponse> {
    const existingUser = await this.userRepository.findByEmail(input.email);
    if (existingUser) {
      throw new ConflictError('A user with this email address already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(input.password, salt);

    const roleRecord = await this.roleRepository.findByName(input.role || 'customer');
    if (!roleRecord) throw new BadRequestError('Invalid role');

    const createdUser = await this.userRepository.create({
      email: input.email,
      password: hashedPassword,
      name: `${input.firstName} ${input.lastName}`,
      firstName: input.firstName,
      lastName: input.lastName,
      phoneNumber: input.phoneNumber,
      address: input.address,
      aptUnit: input.aptUnit,
      city: input.city,
      state: input.state,
      zipCode: input.zipCode,
      heardFrom: input.heardFrom,
      roleId: roleRecord.id,
      authProvider: 'email',
    });

    const token = this.generateToken(createdUser);
    return {
      user: this.sanitizeUser(createdUser),
      token,
    };
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const user = await this.userRepository.findByEmail(input.email);
    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.role === 'customer') {
      throw new UnauthorizedError('Customers must log in using social login (Google/Apple)');
    }

    if (user.authProvider !== 'email') {
      throw new ConflictError(
        `This account is registered using ${user.authProvider} social sign-in. Please log in using that method.`,
      );
    }

    if (!user.password) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(input.password, user.password);
    if (!isMatch) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const token = this.generateToken(user);
    return {
      user: this.sanitizeUser(user),
      token,
    };
  }

  async socialLogin(input: SocialLoginInput): Promise<AuthResponse> {
    const existingUser = await this.userRepository.findByEmail(input.email);

    if (existingUser) {
      if (existingUser.role !== 'customer') {
        throw new ConflictError(
          'This email is registered for a staff or admin account. Please log in using your credentials.',
        );
      }

      if (existingUser.authProvider !== input.provider) {
        throw new ConflictError(
          `This email is already registered using ${existingUser.authProvider}. Please sign in using that method.`,
        );
      }

      const token = this.generateToken(existingUser);
      return {
        user: this.sanitizeUser(existingUser),
        token,
      };
    }

    const roleRecord = await this.roleRepository.findByName('customer');
    if (!roleRecord) throw new BadRequestError('Role not found');

    const nameParts = input.name.split(' ');
    const firstName = nameParts[0] || null;
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : null;

    // Register new Customer via social media login
    const createdUser = await this.userRepository.create({
      email: input.email,
      name: input.name,
      firstName,
      lastName,
      roleId: roleRecord.id,
      authProvider: input.provider,
      providerId: input.providerId,
    });

    const token = this.generateToken(createdUser);
    return {
      user: this.sanitizeUser(createdUser),
      token,
    };
  }

  async forgotPassword(input: ForgotPasswordInput): Promise<void> {
    const user = await this.userRepository.findByEmail(input.email);
    if (!user) {
      // Don't throw an error to prevent email enumeration attacks
      return;
    }

    if (user.authProvider !== 'email') {
      throw new BadRequestError(`Cannot reset password for ${user.authProvider} account.`);
    }

    // Generate a secure 5-digit code (e.g. 10000 to 99999)
    const resetCode = Math.floor(10000 + crypto.randomInt(90000)).toString();

    // Store token in Redis with 1 hour expiration
    await redisClient.set(`pwd_reset:${resetCode}`, user.id, {
      EX: 3600,
    });

    await this.emailService.sendPasswordResetEmail(user.email, resetCode);
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const userId = await redisClient.get(`pwd_reset:${input.code}`);

    if (!userId) {
      throw new BadRequestError('Invalid or expired verification code');
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(input.newPassword, salt);

    await this.userRepository.updatePassword(userId, hashedPassword);

    // Delete token after successful use
    await redisClient.del(`pwd_reset:${input.code}`);
  }

  async logout(token: string): Promise<void> {
    try {
      const decoded = jwt.decode(token) as { exp?: number } | null;
      if (decoded && decoded.exp) {
        const timeLeft = decoded.exp - Math.floor(Date.now() / 1000);
        if (timeLeft > 0) {
          await redisClient.set(`blacklist:${token}`, 'true', {
            EX: timeLeft,
          });
        }
      } else {
        await redisClient.set(`blacklist:${token}`, 'true', {
          EX: 24 * 60 * 60,
        });
      }
    } catch (error) {
      await redisClient.set(`blacklist:${token}`, 'true', {
        EX: 24 * 60 * 60,
      });
    }
  }

  async isTokenBlacklisted(token: string): Promise<boolean> {
    const isBlacklisted = await redisClient.get(`blacklist:${token}`);
    return !!isBlacklisted;
  }
}
