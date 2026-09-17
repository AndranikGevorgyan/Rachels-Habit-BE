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
  InternalServerError,
} from '../shared/errors/app-error';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { EmailService } from './email.service';
import { sanitizeUser } from '../helpers/user.helper';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { env } from '../config/env';
import { BUSINESS_RULES } from '../shared/constants';

interface AuthResponse {
  user: Omit<UserWithRole, 'password'>;
  token: string;
}

export class AuthService {
  constructor(
    private readonly authRepository: IAuthRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly emailService: EmailService,
    private readonly cacheService: ICacheService,
  ) {}

  private generateToken(user: UserWithRole): string {
    return jwt.sign(
      { id: user.id, email: user.email, role: user.role, permissions: user.permissions },
      env.JWT_SECRET,
      {
        expiresIn: env.JWT_EXPIRES_IN as any,
      },
    );
  }

  async register(input: RegisterInput): Promise<AuthResponse> {
    const isVerified = await this.cacheService.get(`auth_verified:signup:${input.email}`);
    if (!isVerified) {
      throw new BadRequestError('Email address must be verified before registration');
    }

    const existingUser = await this.authRepository.findByEmail(input.email);
    if (existingUser) {
      throw new ConflictError('A user with this email address already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(input.password, salt);

    const roleRecord = await this.roleRepository.findByName('customer');
    if (!roleRecord) throw new BadRequestError('Customer role not found');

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
    await this.cacheService.del(`auth_verified:signup:${input.email}`);

    return {
      user: sanitizeUser(createdUser),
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
      user: sanitizeUser(user),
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
        throw new InternalServerError('Firebase Admin is not initialized');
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
        user: sanitizeUser(existingUser),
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
      user: sanitizeUser(createdUser),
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
    const resetCode = crypto.randomInt(10000, 100000).toString();

    // Store token in Redis with TTL from rules
    await this.cacheService.set(`pwd_reset:${user.email}`, resetCode, {
      EX: BUSINESS_RULES.OTP_TTL_SECONDS,
    });

    await this.emailService.sendPasswordResetEmail(user.email, resetCode);
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const isVerified = await this.cacheService.get(`auth_verified:reset_password:${input.email}`);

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
    await this.cacheService.del(`auth_verified:reset_password:${input.email}`);
  }

  async sendSignupVerification(input: SendSignupVerificationInput): Promise<void> {
    const existingUser = await this.authRepository.findByEmail(input.email);
    if (existingUser) {
      throw new ConflictError('A user with this email address already exists');
    }

    // Generate a secure 5-digit code
    const verificationCode = crypto.randomInt(10000, 100000).toString();

    // Store in Redis (TTL from rules)
    await this.cacheService.set(`signup_verification:${input.email}`, verificationCode, {
      EX: BUSINESS_RULES.OTP_TTL_SECONDS,
    });

    await this.emailService.sendSignupVerificationEmail(input.email, verificationCode);
  }

  async verifyAuthCode(input: VerifyAuthCodeInput): Promise<void> {
    const prefix = input.type === 'signup' ? 'signup_verification' : 'pwd_reset';
    const storedCode = await this.cacheService.get(`${prefix}:${input.email}`);

    if (!storedCode || storedCode !== input.code) {
      throw new BadRequestError('Invalid or expired verification code');
    }

    // Code is valid. Mark the email as verified for TTL
    await this.cacheService.set(`auth_verified:${input.type}:${input.email}`, 'true', {
      EX: BUSINESS_RULES.OTP_TTL_SECONDS,
    });

    // Delete the code so it cannot be reused
    await this.cacheService.del(`${prefix}:${input.email}`);
  }

  async logout(token: string): Promise<void> {
    try {
      const decoded = jwt.decode(token) as { exp?: number } | null;
      if (decoded && decoded.exp) {
        const timeLeft = decoded.exp - Math.floor(Date.now() / 1000);
        if (timeLeft > 0) {
          await this.cacheService.set(`blacklist:${token}`, 'true', {
            EX: timeLeft,
          });
        }
      } else {
        await this.cacheService.set(`blacklist:${token}`, 'true', {
          EX: 24 * 60 * 60,
        });
      }
    } catch (error) {
      await this.cacheService.set(`blacklist:${token}`, 'true', {
        EX: 24 * 60 * 60,
      });
    }
  }

  async isTokenBlacklisted(token: string): Promise<boolean> {
    const isBlacklisted = await this.cacheService.get(`blacklist:${token}`);
    return !!isBlacklisted;
  }
}
