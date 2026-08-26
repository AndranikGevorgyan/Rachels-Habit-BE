import { Request, Response } from 'express';
import { UserService } from '../services/user.service';
import { GetUsersQueryInput, CreateUserInput, UpdateUserInput } from '../dtos/user.dto';

export class UserController {
  constructor(private readonly userService: UserService) {}

  getUsers = async (
    req: Request<
      Record<string, never>,
      Record<string, never>,
      Record<string, never>,
      GetUsersQueryInput
    >,
    res: Response,
  ): Promise<void> => {
    const { page, limit, ...filters } = req.query;
    const result = await this.userService.getUsers(page, limit, filters);

    res.status(200).json({
      status: 'success',
      results: result.data.length,
      total: result.total,
      data: { users: result.data },
    });
  };

  getUserById = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const user = await this.userService.getUserById(req.params.id);

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  };

  createUser = async (
    req: Request<Record<string, never>, Record<string, never>, CreateUserInput>,
    res: Response,
  ): Promise<void> => {
    const user = await this.userService.createUser(req.body);

    res.status(201).json({
      status: 'success',
      data: { user },
    });
  };

  updateUser = async (
    req: Request<{ id: string }, Record<string, never>, UpdateUserInput>,
    res: Response,
  ): Promise<void> => {
    const user = await this.userService.updateUser(req.params.id, req.body);

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  };

  updatePushToken = async (
    req: Request<Record<string, never>, Record<string, never>, { pushToken: string }> & {
      user?: { id: string };
    },
    res: Response,
  ): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new Error('User not authenticated');

    await this.userService.updateUser(userId, { pushToken: req.body.pushToken });

    res.status(200).json({
      status: 'success',
      message: 'Push token updated successfully',
    });
  };
}
