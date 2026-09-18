import { Request, Response } from 'express';
import { UserService } from '../services/user.service';
import {
  GetUsersQueryInput,
  CreateUserInput,
  UpdateUserInput,
  AdminAddUserInput,
} from '../dtos/user.dto';
import { NotFoundError, UnauthorizedError } from '../shared/errors/app-error';
import { generateCsv } from '../utils/csv.util';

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
    let { page, limit, export: exportFormat, ...filters } = req.query;
    if (exportFormat === 'csv') {
      limit = 10000; // hard cap for export
      page = 1;
    }
    const result = await this.userService.getUsers(page, limit, filters);

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.data);
      res.header('Content-Type', 'text/csv');
      res.attachment('users_export.csv');
      res.send(csv);
      return;
    }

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

  adminAddUser = async (
    req: Request<Record<string, never>, Record<string, never>, AdminAddUserInput>,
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

  deleteUser = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.userService.deactivateUser(req.params.id);
    res.status(204).json({
      status: 'success',
      data: null,
    });
  };

  updatePushToken = async (
    req: Request<Record<string, never>, Record<string, never>, { pushToken: string }> & {
      user?: { id: string };
    },
    res: Response,
  ): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedError('User not authenticated');

    await this.userService.updateUser(userId, { pushToken: req.body.pushToken });

    res.status(200).json({
      status: 'success',
      message: 'Push token updated successfully',
    });
  };

  getMe = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedError('User not authenticated');

    const user = await this.userService.getUserById(userId);

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  };

  updateMe = async (
    req: Request<Record<string, never>, Record<string, never>, UpdateUserInput> & {
      user?: { id: string };
    },
    res: Response,
  ): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedError('User not authenticated');

    // Make sure users cannot elevate their own privileges or change their status
    const updateData = { ...req.body };
    delete updateData.role;
    delete updateData.status;
    delete updateData.isBlocked;
    
    const user = await this.userService.updateUser(userId, updateData);

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  };

  // Role-based User Management
  getUsersByRole = async (
    req: Request<
      { roleName: string },
      Record<string, never>,
      Record<string, never>,
      GetUsersQueryInput
    >,
    res: Response,
  ): Promise<void> => {
    let { page, limit, export: exportFormat, ...filters } = req.query;
    if (exportFormat === 'csv') {
      limit = 10000; // hard cap for export
      page = 1;
    }
    const result = await this.userService.getUsers(page, limit, {
      ...filters,
      role: req.params.roleName,
    });

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.data);
      res.header('Content-Type', 'text/csv');
      res.attachment(`${req.params.roleName}s_export.csv`);
      res.send(csv);
      return;
    }

    res.status(200).json({
      status: 'success',
      results: result.data.length,
      total: result.total,
      data: { users: result.data },
    });
  };

  getUserByIdAndRole = async (
    req: Request<{ roleName: string; id: string }>,
    res: Response,
  ): Promise<void> => {
    const user = await this.userService.getUserById(req.params.id);
    if (user.role !== req.params.roleName) {
      throw new NotFoundError(`User with role ${req.params.roleName} not found`);
    }

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  };

  createUserByRole = async (
    req: Request<{ roleName: string }, Record<string, never>, CreateUserInput>,
    res: Response,
  ): Promise<void> => {
    const userData = { ...req.body, role: req.params.roleName };
    const user = await this.userService.createUser(userData);

    res.status(201).json({
      status: 'success',
      data: { user },
    });
  };

  updateUserByRole = async (
    req: Request<{ roleName: string; id: string }, Record<string, never>, UpdateUserInput>,
    res: Response,
  ): Promise<void> => {
    // Optionally verify existing user has the correct role before updating
    const existingUser = await this.userService.getUserById(req.params.id);
    if (existingUser.role !== req.params.roleName) {
      throw new NotFoundError(`User with role ${req.params.roleName} not found`);
    }

    const updateData = { ...req.body, role: req.params.roleName };
    const user = await this.userService.updateUser(req.params.id, updateData);

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  };

  deleteUserByRole = async (
    req: Request<{ roleName: string; id: string }>,
    res: Response,
  ): Promise<void> => {
    const existingUser = await this.userService.getUserById(req.params.id);
    if (existingUser.role !== req.params.roleName) {
      throw new NotFoundError(`User with role ${req.params.roleName} not found`);
    }

    await this.userService.deactivateUser(req.params.id);

    res.status(204).json({
      status: 'success',
      data: null,
    });
  };
}
