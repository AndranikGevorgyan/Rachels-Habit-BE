import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getAuth } from 'firebase-admin/auth';
import { firebaseApp } from '../config/firebase';
import {
  IAuthRepository,
  UserWithRole,
} from '../interfaces/repositories/auth.repository.interface';
import {
  RegisterInput,
  LoginInput,
  SocialLoginInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  SendSignupVerificationInput,
  VerifyAuthCodeInput,
} from '../dtos/auth.dto';
import {
  ConflictError,
  UnauthorizedError,
  BadRequestError,
  NotFoundError,
  ForbiddenError,
} from '../shared/errors/app-error';
import { redisClient } from '../db/redis';
import { EmailService } from './email.service';

import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { env } from '../config/env';

interface AuthResponse {
  user: Omit<UserWithRole, 'password'>;
  token: string;
}

export class AuthService {
  constructor(
    private readonly authRepository: IAuthRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly emailService: EmailService,
  ) {}

  private generateToken(user: UserWithRole): string {
    return jwt.sign(
      { id: user.id, email: user.email, role: user.role, permissions: user.permissions },
      env.JWT_SECRET,
      {
        expiresIn: env.JWT_EXPIRES_IN as unknown as number,
      },
    );
  }

  private sanitizeUser(user: UserWithRole): Omit<UserWithRole, 'password'> {
    const userWithoutPassword = { ...user } as Omit<UserWithRole, 'password'>;
    delete (userWithoutPassword as unknown as { password?: string }).password;
    return userWithoutPassword;
  }

  async register(input: RegisterInput): Promise<AuthResponse> {
    const isVerified = await redisClient.get(`auth_verified:signup:${input.email}`);
    if (!isVerified) {
      throw new BadRequestError('Email address must be verified before registration');
    }

    const existingUser = await this.authRepository.findByEmail(input.email);
    if (existingUser) {
      throw new ConflictError('A user with this email address already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(input.password, salt);

    const roleRecord = await this.roleRepository.findByName(input.role || 'customer');
    if (!roleRecord) throw new BadRequestError('Invalid role');

    const createdUser = await this.authRepository.create({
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

    // Clean up verification flag
    await redisClient.del(`auth_verified:signup:${input.email}`);

    return {
      user: this.sanitizeUser(createdUser),
      token,
    };
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const user = await this.authRepository.findByEmail(input.email);
    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.isBlocked) {
      throw new ForbiddenError('Your account has been blocked. Please contact support.');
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
    if (firebaseApp) {
      try {
        const decodedToken = await getAuth(firebaseApp).verifyIdToken(input.idToken);
        if (decodedToken.email !== input.email) {
          throw new UnauthorizedError('Token email does not match provided email');
        }
      } catch (error) {
        throw new UnauthorizedError('Invalid or expired ID token');
      }
    } else {
      // In development/testing environments without Firebase configured, we might bypass or warn
      // For production, we should throw if firebaseApp is not initialized
      if (process.env.NODE_ENV === 'production') {
        throw new Error('Firebase Admin is not initialized');
      }
    }

    const existingUser = await this.authRepository.findByEmail(input.email);

    if (existingUser) {
      if (existingUser.isBlocked) {
        throw new ForbiddenError('Your account has been blocked. Please contact support.');
      }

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
    const createdUser = await this.authRepository.create({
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
    const user = await this.authRepository.findByEmail(input.email);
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
    await redisClient.set(`pwd_reset:${user.email}`, resetCode, {
      EX: 3600,
    });

    await this.emailService.sendPasswordResetEmail(user.email, resetCode);
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const isVerified = await redisClient.get(`auth_verified:reset_password:${input.email}`);

    if (!isVerified) {
      throw new BadRequestError('Email address must be verified before resetting password');
    }

    const user = await this.authRepository.findByEmail(input.email);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(input.newPassword, salt);

    await this.authRepository.updatePassword(user.id, hashedPassword);

    // Delete verification flag after successful use
    await redisClient.del(`auth_verified:reset_password:${input.email}`);
  }

  async sendSignupVerification(input: SendSignupVerificationInput): Promise<void> {
    const existingUser = await this.authRepository.findByEmail(input.email);
    if (existingUser) {
      throw new ConflictError('A user with this email address already exists');
    }

    // Generate a secure 5-digit code
    const verificationCode = Math.floor(10000 + crypto.randomInt(90000)).toString();

    // Store in Redis (1 hour expiry)
    await redisClient.set(`signup_verification:${input.email}`, verificationCode, {
      EX: 3600,
    });

    await this.emailService.sendSignupVerificationEmail(input.email, verificationCode);
  }

  async verifyAuthCode(input: VerifyAuthCodeInput): Promise<void> {
    const prefix = input.type === 'signup' ? 'signup_verification' : 'pwd_reset';
    const storedCode = await redisClient.get(`${prefix}:${input.email}`);

    if (!storedCode || storedCode !== input.code) {
      throw new BadRequestError('Invalid or expired verification code');
    }

    // Code is valid. Mark the email as verified for 1 hour.
    await redisClient.set(`auth_verified:${input.type}:${input.email}`, 'true', {
      EX: 3600,
    });

    // Delete the code so it cannot be reused
    await redisClient.del(`${prefix}:${input.email}`);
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
