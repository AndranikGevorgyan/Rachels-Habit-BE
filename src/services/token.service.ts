import jwt from 'jsonwebtoken';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { UserWithRole } from '../interfaces/repositories/auth.repository.interface';
import { env } from '../config/env';

export class TokenService {
  constructor(private readonly cacheService: ICacheService) {}

  generateToken(user: UserWithRole): string {
    return jwt.sign(
      { id: user.id, email: user.email, role: user.role, permissions: user.permissions },
      env.JWT_SECRET,
      {
        expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
      },
    );
  }

  async blacklistToken(token: string): Promise<void> {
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
