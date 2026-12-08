import crypto from 'crypto';
import { TokenService } from './token.service';
import { PasswordService } from './password.service';
import { getAuth } from 'firebase-admin/auth';
import { firebaseApp } from '../config/firebase';
import { logger } from '../shared/logger';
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
  ChangePasswordInput,
} from '../dtos/auth.dto';
import {
  ConflictError,
  UnauthorizedError,
  BadRequestError,
  NotFoundError,
  ForbiddenError,
  InternalServerError,
  AccountPendingDeletionError,
} from '../shared/errors/app-error';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { EmailService } from './email.service';
import { sanitizeUser } from '../helpers/user.helper';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { BUSINESS_RULES } from '../shared/constants';
import { ZipCodeService } from './zip_code.service';

interface AuthResponse {
  user: Omit<UserWithRole, 'password'>;
  token: string;
  refreshToken: string;
}

export class AuthService {
  constructor(
    private readonly authRepository: IAuthRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly emailService: EmailService,
    private readonly cacheService: ICacheService,
    private readonly tokenService: TokenService,
    private readonly passwordService: PasswordService,
    private readonly zipCodeService?: ZipCodeService,
  ) {}

  async register(input: RegisterInput): Promise<AuthResponse> {
    if (this.zipCodeService) {
      await this.zipCodeService.validateDeliveryZipCode(input.zipCode);
    }

    const isVerified = await this.cacheService.get(`auth_verified:signup:${input.email}`);
    if (!isVerified) {
      throw new BadRequestError('Email address must be verified before registration');
    }

    const existingUser = await this.authRepository.findByEmail(input.email);
    if (existingUser) {
      throw new ConflictError('A user with this email address already exists');
    }

    const hashedPassword = await this.passwordService.hashPassword(input.password);

    const roleRecord = await this.roleRepository.findByName('customer');
    if (!roleRecord) throw new BadRequestError('Customer role not found');

    const createdUser = await this.authRepository.create({
      userCode: `CUS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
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

    const { token, refreshToken } = this.tokenService.generateTokenPair(createdUser);

    // Clean up verification flag
    await this.cacheService.del(`auth_verified:signup:${input.email}`);

    return {
      user: sanitizeUser(createdUser),
      token,
      refreshToken,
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

    if (user.authProvider !== 'email') {
      throw new ConflictError(
        `This account is registered using ${user.authProvider} social sign-in. Please log in using that method.`,
      );
    }

    if (!user.password) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const isMatch = await this.passwordService.comparePassword(input.password, user.password);
    if (!isMatch) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.status === 'deleted') {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.status === 'pending_deletion') {
      if (input.restore === true) {
        await this.authRepository.restoreUser(user.id);
        user.status = 'regular';
        user.deletedAt = null;
      } else {
        const deletedTimestamp = user.deletedAt ? new Date(user.deletedAt).getTime() : Date.now();
        const elapsedDays = Math.floor((Date.now() - deletedTimestamp) / (1000 * 60 * 60 * 24));
        const daysRemaining = Math.max(0, 30 - elapsedDays);
        throw new AccountPendingDeletionError(
          'Your account is scheduled for permanent deletion. Do you want to restore your account?',
          {
            deletedAt: user.deletedAt || new Date(),
            daysRemaining,
          },
        );
      }
    } else if (user.status === 'inactive') {
      throw new ForbiddenError('Your account has been deactivated. Please contact support.');
    }

    const { token, refreshToken } = this.tokenService.generateTokenPair(user);
    return {
      user: sanitizeUser(user),
      token,
      refreshToken,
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
      if (process.env.NODE_ENV !== 'development') {
        throw new InternalServerError(
          'Firebase Admin is not initialized in a non-development environment',
        );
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

      if (existingUser.status === 'deleted') {
        throw new UnauthorizedError('Account has been deleted');
      }

      if (existingUser.status === 'pending_deletion') {
        if (input.restore === true) {
          await this.authRepository.restoreUser(existingUser.id);
          existingUser.status = 'regular';
          existingUser.deletedAt = null;
        } else {
          const deletedTimestamp = existingUser.deletedAt
            ? new Date(existingUser.deletedAt).getTime()
            : Date.now();
          const elapsedDays = Math.floor((Date.now() - deletedTimestamp) / (1000 * 60 * 60 * 24));
          const daysRemaining = Math.max(0, 30 - elapsedDays);
          throw new AccountPendingDeletionError(
            'Your account is scheduled for permanent deletion. Do you want to restore your account?',
            {
              deletedAt: existingUser.deletedAt || new Date(),
              daysRemaining,
            },
          );
        }
      } else if (existingUser.status === 'inactive') {
        throw new ForbiddenError('Your account has been deactivated. Please contact support.');
      }

      const { token, refreshToken } = this.tokenService.generateTokenPair(existingUser);
      return {
        user: sanitizeUser(existingUser),
        token,
        refreshToken,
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

    const { token, refreshToken } = this.tokenService.generateTokenPair(createdUser);
    return {
      user: sanitizeUser(createdUser),
      token,
      refreshToken,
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

    try {
      await this.emailService.sendPasswordResetEmail(user.email, resetCode);
    } catch (err) {
      if (process.env.NODE_ENV === 'development') {
        logger.warn(
          `Failed to send password reset email to ${user.email}. Verification code for manual use: [ ${resetCode} ]`,
        );
      } else {
        logger.error(`Failed to send password reset email to ${user.email}`);
      }
      throw err;
    }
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

    const hashedPassword = await this.passwordService.hashPassword(input.newPassword);

    await this.authRepository.updatePassword(user.id, hashedPassword);
    await this.tokenService.markPasswordChanged(user.id);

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

    try {
      await this.emailService.sendSignupVerificationEmail(input.email, verificationCode);
    } catch (err) {
      if (process.env.NODE_ENV === 'development') {
        logger.warn(
          `Failed to send signup verification email to ${input.email}. Verification code for manual use: [ ${verificationCode} ]`,
        );
      } else {
        logger.error(`Failed to send signup verification email to ${input.email}`);
      }
      throw err;
    }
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

  async changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
    const user = await this.authRepository.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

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
    await this.authRepository.updatePassword(user.id, hashedPassword);
    await this.tokenService.markPasswordChanged(user.id);
  }

  private assertActiveUser(user: UserWithRole | null): UserWithRole {
    if (!user) {
      throw new UnauthorizedError('User account not found');
    }
    if (user.isBlocked) {
      throw new ForbiddenError('Your account has been blocked. Please contact support.');
    }
    if (user.status === 'deleted') {
      throw new UnauthorizedError('Account has been deleted');
    }
    if (user.status === 'pending_deletion') {
      throw new UnauthorizedError('Account is scheduled for deletion');
    }
    if (user.status === 'inactive') {
      throw new ForbiddenError('Your account has been deactivated. Please contact support.');
    }
    return user;
  }

  async refreshSession(params: {
    refreshToken?: string;
    accessToken?: string;
  }): Promise<AuthResponse> {
    if (params.refreshToken) {
      const { payload, gracePair } = await this.tokenService.verifyRefreshToken(
        params.refreshToken,
      );
      const user = this.assertActiveUser(await this.authRepository.findById(payload.id));

      if (gracePair) {
        return {
          user: sanitizeUser(user),
          token: gracePair.token,
          refreshToken: gracePair.refreshToken,
        };
      }

      const { token, refreshToken } = await this.tokenService.rotateRefreshToken(payload, user);
      return {
        user: sanitizeUser(user),
        token,
        refreshToken,
      };
    }

    if (params.accessToken) {
      const payload = await this.tokenService.verifyAccessToken(params.accessToken);
      const user = this.assertActiveUser(await this.authRepository.findById(payload.id));
      const { token, refreshToken } = this.tokenService.generateTokenPair(user);
      return {
        user: sanitizeUser(user),
        token,
        refreshToken,
      };
    }

    throw new UnauthorizedError('Refresh token is required');
  }

  async logout(token?: string, refreshToken?: string): Promise<void> {
    if (token) {
      await this.tokenService.blacklistToken(token);
    }
    if (refreshToken) {
      await this.tokenService.blacklistRefreshToken(refreshToken);
    }
  }

  async isTokenBlacklisted(token: string): Promise<boolean> {
    return this.tokenService.isTokenBlacklisted(token);
  }
}
