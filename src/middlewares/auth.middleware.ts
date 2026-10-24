import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError, ForbiddenError } from '../shared/errors/app-error';
import { tokenService } from '../container';

export type RequiredAuthRequest = Request & {
  user: {
    id: string;
    email: string;
    role: string;
    permissions: string[];
  };
};

interface DecodedToken {
  id: string;
  email: string;
  role: string;
  permissions: string[];
}

export const authenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Authentication token required'));
  }

  const token = authHeader.split(' ')[1];
  try {
    const isBlacklisted = await tokenService.isTokenBlacklisted(token);
    if (isBlacklisted) {
      return next(new UnauthorizedError('Session has expired or you are logged out'));
    }

    const decoded = jwt.verify(token, env.JWT_SECRET) as DecodedToken;
    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      permissions: decoded.permissions || [],
    };
    next();
  } catch (error) {
    next(new UnauthorizedError('Invalid or expired authentication token'));
  }
};

export const authorize = (...roles: string[]) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      return next(new UnauthorizedError('Not authenticated'));
    }
    if (!roles.includes(user.role)) {
      return next(new ForbiddenError('You do not have permission to perform this action'));
    }
    next();
  };
};

export const requirePermission = (permission: string) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      return next(new UnauthorizedError('Not authenticated'));
    }
    if (!user.permissions || !user.permissions.includes(permission)) {
      return next(new ForbiddenError(`You lack the required permission: ${permission}`));
    }
    next();
  };
};

export const requireAnyPermission = (...permissions: string[]) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      return next(new UnauthorizedError('Not authenticated'));
    }
    const userPerms = user.permissions || [];
    if (!permissions.some((p) => userPerms.includes(p))) {
      return next(
        new ForbiddenError(`You lack the required permission: ${permissions.join(' or ')}`),
      );
    }
    next();
  };
};

export type AuthenticatedRequest = RequiredAuthRequest;
