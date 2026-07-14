import { Request, Response, NextFunction } from 'express';
import { RoleService } from '../services/role.service';
import { NotFoundError } from '../shared/errors/app-error';

export class RoleController {
  constructor(private readonly roleService: RoleService) {}

  public getRoles = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const roles = await this.roleService.getRoles();
      res.status(200).json({ success: true, data: roles });
    } catch (error) {
      next(error);
    }
  };

  public getRoleById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const role = await this.roleService.getRoleById(req.params.id);
      if (!role) {
        throw new NotFoundError('Role not found');
      }
      res.status(200).json({ success: true, data: role });
    } catch (error) {
      next(error);
    }
  };

  public createRole = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const role = await this.roleService.createRole(req.body);
      res.status(201).json({ success: true, data: role });
    } catch (error) {
      next(error);
    }
  };

  public updateRole = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const role = await this.roleService.updateRole(req.params.id, req.body);
      res.status(200).json({ success: true, data: role });
    } catch (error) {
      next(error);
    }
  };

  public deleteRole = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.roleService.deleteRole(req.params.id);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  };
}
