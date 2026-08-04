import { Request, Response } from 'express';
import { AuthService } from '../services/auth.service';
import jwt from 'jsonwebtoken';
import { redisClient } from '../db/redis';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.register(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        user: result.user,
        token: result.token,
      },
    });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.login(req.body);

    res.status(200).json({
      status: 'success',
      data: {
        user: result.user,
        token: result.token,
      },
    });
  };

  socialLogin = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.socialLogin(req.body);

    res.status(200).json({
      status: 'success',
      data: {
        user: result.user,
        token: result.token,
      },
    });
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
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

    res.status(200).json({
      status: 'success',
      message: 'Logged out successfully',
    });
  };

  forgotPassword = async (req: Request, res: Response): Promise<void> => {
    await this.authService.forgotPassword(req.body);

    res.status(200).json({
      status: 'success',
      message: 'If the email exists, a password reset link has been sent.',
    });
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    await this.authService.resetPassword(req.body);

    res.status(200).json({
      status: 'success',
      message: 'Password has been successfully reset. You can now log in.',
    });
  };
}
