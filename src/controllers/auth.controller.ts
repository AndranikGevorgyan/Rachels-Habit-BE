import { Request, Response } from 'express';
import { AuthService } from '../services/auth.service';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';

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
      await this.authService.logout(token);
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

  sendSignupVerification = async (req: Request, res: Response): Promise<void> => {
    await this.authService.sendSignupVerification(req.body);

    res.status(200).json({
      status: 'success',
      message: 'If the email is valid and not already in use, a verification code has been sent.',
    });
  };

  verifyAuthCode = async (req: Request, res: Response): Promise<void> => {
    await this.authService.verifyAuthCode(req.body);

    res.status(200).json({
      status: 'success',
      message: 'Code successfully verified. You can now proceed.',
    });
  };

  changePassword = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    await this.authService.changePassword(user.id, req.body);

    res.status(200).json({
      status: 'success',
      message: 'Password has been successfully changed.',
    });
  };
}
