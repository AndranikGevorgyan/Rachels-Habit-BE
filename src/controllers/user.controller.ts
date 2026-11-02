import { Request, Response } from 'express';
import { UserService } from '../services/user.service';
import {
  GetUsersQueryInput,
  CreateUserInput,
  UpdateUserInput,
  AdminAddUserInput,
  UpdateMeInput,
  UpdateMyPasswordInput,
  DeleteMeInput,
} from '../dtos/user.dto';
import { UnauthorizedError } from '../shared/errors/app-error';
import { generateCsv, mapUserToCsvRow } from '../utils/csv.util';
import {
  mapToAdminUserResponse,
  mapToAdminAddedUserResponse,
  mapToRoleScopedUserResponse,
  mapToMyProfileResponse,
} from '../mappers/user.mapper';

export class UserController {
  constructor(private readonly userService: UserService) {}

  getDeliveryMilestone = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) {
      throw new UnauthorizedError('User not authenticated');
    }
    const milestone = await this.userService.checkDeliveryMilestone(userId);
    res.status(200).json(milestone);
  };

  getUsers = async (
    req: Request<
      Record<string, never>,
      Record<string, never>,
      Record<string, never>,
      GetUsersQueryInput
    >,
    res: Response,
  ): Promise<void> => {
    const { export: exportFormat, ...filters } = req.query;
    let { page, limit } = req.query;
    if (exportFormat === 'csv') {
      limit = 10000; // hard cap for export
      page = 1;
    }
    const result = await this.userService.getUsers(page, limit, filters);

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.data.map(mapUserToCsvRow));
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
      data: { user: mapToAdminUserResponse(user) },
    });
  };

  createUser = async (
    req: Request<Record<string, never>, Record<string, never>, CreateUserInput>,
    res: Response,
  ): Promise<void> => {
    const user = await this.userService.createUser(req.body);

    res.status(201).json({
      status: 'success',
      data: { user: mapToAdminUserResponse(user) },
    });
  };

  adminAddUser = async (
    req: Request<Record<string, never>, Record<string, never>, AdminAddUserInput>,
    res: Response,
  ): Promise<void> => {
    const user = await this.userService.adminAddUser(req.body);

    res.status(201).json({
      status: 'success',
      data: { user: mapToAdminAddedUserResponse(user) },
    });
  };

  updateUser = async (
    req: Request<{ id: string }, Record<string, never>, UpdateUserInput>,
    res: Response,
  ): Promise<void> => {
    const user = await this.userService.updateUser(req.params.id, req.body);

    res.status(200).json({
      status: 'success',
      data: { user: mapToAdminUserResponse(user) },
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

  getMe = async (req: Request & { user?: { id: string } }, res: Response): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedError('User not authenticated');

    const user = await this.userService.getUserById(userId);

    res.status(200).json({
      status: 'success',
      data: { user: mapToMyProfileResponse(user) },
    });
  };

  updateMe = async (
    req: Request<Record<string, never>, Record<string, never>, UpdateMeInput> & {
      user?: { id: string };
    },
    res: Response,
  ): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedError('User not authenticated');

    const user = await this.userService.updateUser(userId, req.body);

    res.status(200).json({
      status: 'success',
      data: { user: mapToMyProfileResponse(user) },
    });
  };

  updateMyPassword = async (
    req: Request<Record<string, never>, Record<string, never>, UpdateMyPasswordInput> & {
      user?: { id: string };
    },
    res: Response,
  ): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedError('User not authenticated');

    await this.userService.updateMyPassword(userId, req.body);

    res.status(200).json({
      status: 'success',
      message: 'Password has been successfully changed.',
    });
  };

  deleteMe = async (
    req: Request<Record<string, never>, Record<string, never>, DeleteMeInput> & {
      user?: { id: string };
    },
    res: Response,
  ): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedError('User not authenticated');

    await this.userService.deleteMe(userId, req.body.password);

    res.status(200).json({
      status: 'success',
      message:
        'Your account has been scheduled for deletion. Your personal information and account will be permanently erased in 30 days.',
      data: null,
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
    const { export: exportFormat, ...filters } = req.query;
    let { page, limit } = req.query;
    if (exportFormat === 'csv') {
      limit = 10000; // hard cap for export
      page = 1;
    }
    const result = await this.userService.getUsers(page, limit, {
      ...filters,
      role: req.params.roleName,
    });

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.data.map(mapUserToCsvRow));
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
    const user = await this.userService.getUserById(req.params.id, req.params.roleName);

    res.status(200).json({
      status: 'success',
      data: { user: mapToRoleScopedUserResponse(user) },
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
      data: { user: mapToRoleScopedUserResponse(user) },
    });
  };

  updateUserByRole = async (
    req: Request<{ roleName: string; id: string }, Record<string, never>, UpdateUserInput>,
    res: Response,
  ): Promise<void> => {
    const updateData = { ...req.body, role: req.params.roleName };
    const user = await this.userService.updateUser(req.params.id, updateData, req.params.roleName);

    res.status(200).json({
      status: 'success',
      data: { user: mapToRoleScopedUserResponse(user) },
    });
  };

  deleteUserByRole = async (
    req: Request<{ roleName: string; id: string }>,
    res: Response,
  ): Promise<void> => {
    await this.userService.deactivateUser(req.params.id, req.params.roleName);

    res.status(204).json({
      status: 'success',
      data: null,
    });
  };

  updateUserPermissions = async (req: Request, res: Response): Promise<void> => {
    const userId = req.params.id;
    const { permissions } = req.body;

    const user = await this.userService.updateUserPermissions(userId, permissions);

    res.status(200).json({
      status: 'success',
      data: { user },
    });
  };

  getNotificationSettings = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user!.id;
    const settings = await this.userService.getNotificationSettings(userId);
    res.status(200).json({
      status: 'success',
      data: { settings },
    });
  };

  updateNotificationSettings = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user!.id;
    const settings = await this.userService.updateNotificationSettings(userId, req.body);
    res.status(200).json({
      status: 'success',
      data: { settings },
    });
  };
}
