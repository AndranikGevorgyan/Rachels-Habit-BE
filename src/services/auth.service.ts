import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { IUserRepository } from '../repositories/auth.repository';
import { RegisterInput, LoginInput, SocialLoginInput } from '../dtos/auth.dto';
import { ConflictError, UnauthorizedError, BadRequestError } from '../shared/errors/app-error';

import { UserWithRole } from '../repositories/auth.repository';
import { RoleRepository } from '../repositories/role.repository';
import { env } from '../config/env';

interface AuthResponse {
  user: Omit<UserWithRole, 'password'>;
  token: string;
}

export class AuthService {
  private readonly roleRepository = new RoleRepository();

  constructor(private readonly userRepository: IUserRepository) {}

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
      name: input.name,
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

    // Register new Customer via social media login
    const createdUser = await this.userRepository.create({
      email: input.email,
      name: input.name,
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
}
