import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { UserWithRole } from '../interfaces/repositories/auth.repository.interface';
import { env } from '../config/env';
import { UnauthorizedError } from '../shared/errors/app-error';

export interface AccessTokenPayload {
  id: string;
  email: string;
  role: string;
  permissions: string[];
  tokenType?: 'access';
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  id: string;
  email: string;
  role: string;
  tokenType: 'refresh';
  jti: string;
  iat?: number;
  exp?: number;
}

export interface TokenPair {
  token: string;
  refreshToken: string;
}

const REFRESH_GRACE_SECONDS = 30;
const PASSWORD_CHANGED_TTL_SECONDS = 91 * 24 * 60 * 60;

export class TokenService {
  constructor(private readonly cacheService: ICacheService) {}

  private getRefreshSecret(): string {
    return env.JWT_REFRESH_SECRET || `${env.JWT_SECRET}:refresh`;
  }

  generateToken(user: UserWithRole): string {
    const expiresIn =
      user.role === 'customer' && env.CUSTOMER_JWT_EXPIRES_IN
        ? env.CUSTOMER_JWT_EXPIRES_IN
        : env.JWT_EXPIRES_IN;

    return jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        permissions: user.permissions,
        tokenType: 'access',
      },
      env.JWT_SECRET,
      {
        expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
      },
    );
  }

  generateRefreshToken(user: UserWithRole): string {
    const expiresIn =
      user.role === 'customer' ? env.CUSTOMER_REFRESH_EXPIRES_IN : env.JWT_REFRESH_EXPIRES_IN;

    return jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        tokenType: 'refresh',
        jti: crypto.randomUUID(),
      },
      this.getRefreshSecret(),
      {
        expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
      },
    );
  }

  generateTokenPair(user: UserWithRole): TokenPair {
    return {
      token: this.generateToken(user),
      refreshToken: this.generateRefreshToken(user),
    };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    const isBlacklisted = await this.isTokenBlacklisted(token);
    if (isBlacklisted) {
      throw new UnauthorizedError('Session has expired or you are logged out');
    }

    let decoded: AccessTokenPayload;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as AccessTokenPayload;
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    if ((decoded as unknown as { tokenType?: string }).tokenType === 'refresh') {
      throw new UnauthorizedError('Invalid authentication token type');
    }

    if (await this.isIssuedBeforePasswordChange(decoded.id, decoded.iat)) {
      throw new UnauthorizedError('Session invalidated due to password change');
    }

    return decoded;
  }

  async verifyRefreshToken(refreshToken: string): Promise<{
    payload: RefreshTokenPayload;
    gracePair?: TokenPair;
  }> {
    let decoded: RefreshTokenPayload;
    try {
      decoded = jwt.verify(refreshToken, this.getRefreshSecret()) as RefreshTokenPayload;
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    if (decoded.tokenType !== 'refresh' || !decoded.id) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    if (await this.isIssuedBeforePasswordChange(decoded.id, decoded.iat)) {
      throw new UnauthorizedError('Session invalidated due to password change');
    }

    const rawBlacklisted = await this.cacheService.get(`blacklist:${refreshToken}`);
    if (rawBlacklisted) {
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    if (decoded.jti) {
      const jtiStatus = await this.cacheService.get(`blacklist:jti:${decoded.jti}`);
      if (jtiStatus === 'revoked') {
        throw new UnauthorizedError('Refresh token has been revoked');
      }
      if (jtiStatus === 'rotated') {
        const cachedGrace = await this.cacheService.get(`refresh_grace:${decoded.jti}`);
        if (cachedGrace) {
          try {
            const parsed = JSON.parse(cachedGrace) as {
              token: string;
              refreshToken: string;
              userId: string;
            };
            if (parsed.userId === decoded.id && parsed.token && parsed.refreshToken) {
              return {
                payload: decoded,
                gracePair: { token: parsed.token, refreshToken: parsed.refreshToken },
              };
            }
          } catch {
            // Fall through to rejection if cache payload is malformed
          }
        }
        throw new UnauthorizedError('Refresh token has already been used');
      }
    }

    return { payload: decoded };
  }

  async rotateRefreshToken(
    oldPayload: RefreshTokenPayload,
    user: UserWithRole,
  ): Promise<TokenPair> {
    const newPair = this.generateTokenPair(user);

    if (oldPayload.jti) {
      const timeLeft = oldPayload.exp
        ? Math.max(1, oldPayload.exp - Math.floor(Date.now() / 1000))
        : 30 * 24 * 60 * 60;

      // Allow brief concurrent-request grace window so parallel mobile requests do not trigger false logouts
      await this.cacheService.set(
        `refresh_grace:${oldPayload.jti}`,
        JSON.stringify({
          token: newPair.token,
          refreshToken: newPair.refreshToken,
          userId: user.id,
        }),
        { EX: REFRESH_GRACE_SECONDS },
      );

      await this.cacheService.set(`blacklist:jti:${oldPayload.jti}`, 'rotated', {
        EX: timeLeft,
      });
    }

    return newPair;
  }

  async blacklistToken(token: string): Promise<void> {
    try {
      const decoded = jwt.decode(token) as { exp?: number } | null;
      if (decoded && decoded.exp) {
        const timeLeft = decoded.exp - Math.floor(Date.now() / 1000);
        if (timeLeft > 0) {
          await this.cacheService.set(`blacklist:${token}`, 'revoked', {
            EX: timeLeft,
          });
        }
      } else {
        await this.cacheService.set(`blacklist:${token}`, 'revoked', {
          EX: 24 * 60 * 60,
        });
      }
    } catch {
      await this.cacheService.set(`blacklist:${token}`, 'revoked', {
        EX: 24 * 60 * 60,
      });
    }
  }

  async blacklistRefreshToken(refreshToken: string): Promise<void> {
    try {
      const decoded = jwt.decode(refreshToken) as { exp?: number; jti?: string } | null;
      const timeLeft = decoded?.exp
        ? decoded.exp - Math.floor(Date.now() / 1000)
        : 90 * 24 * 60 * 60;

      if (decoded?.jti) {
        await this.cacheService.del(`refresh_grace:${decoded.jti}`);
        if (timeLeft > 0) {
          await this.cacheService.set(`blacklist:jti:${decoded.jti}`, 'revoked', {
            EX: timeLeft,
          });
        }
      }

      if (timeLeft > 0) {
        await this.cacheService.set(`blacklist:${refreshToken}`, 'revoked', {
          EX: timeLeft,
        });
      }
    } catch {
      await this.cacheService.set(`blacklist:${refreshToken}`, 'revoked', {
        EX: 90 * 24 * 60 * 60,
      });
    }
  }

  async markPasswordChanged(userId: string): Promise<void> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    await this.cacheService.set(`password_changed_at:${userId}`, String(nowSeconds), {
      EX: PASSWORD_CHANGED_TTL_SECONDS,
    });
  }

  private async isIssuedBeforePasswordChange(userId: string, iat?: number): Promise<boolean> {
    if (!iat) return false;
    const raw = await this.cacheService.get(`password_changed_at:${userId}`);
    if (!raw) return false;
    const changedAt = parseInt(raw, 10);
    if (isNaN(changedAt)) return false;
    return iat < changedAt;
  }

  async isTokenBlacklisted(token: string): Promise<boolean> {
    const isBlacklisted = await this.cacheService.get(`blacklist:${token}`);
    return !!isBlacklisted;
  }
}
