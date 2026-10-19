import { Request, Response } from 'express';
import { RoleService } from '../services/role.service';
import { NotFoundError } from '../shared/errors/app-error';

export class RoleController {
  constructor(private readonly roleService: RoleService) {}

  public getRoles = async (req: Request, res: Response): Promise<void> => {
    const { page, limit, search, roleId, roleCode, includeCustomer } = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      roleId?: string;
      roleCode?: string;
      includeCustomer?: boolean;
    };
    const result = await this.roleService.getRoles(page, limit, {
      search,
      roleId,
      roleCode,
      includeCustomer,
    });
    res.status(200).json({ success: true, ...result });
  };

  public getRoleById = async (req: Request, res: Response): Promise<void> => {
    const role = await this.roleService.getRoleById(req.params.id);
    if (!role) {
      throw new NotFoundError('Role not found');
    }
    res.status(200).json({ success: true, data: role });
  };

  public createRole = async (req: Request, res: Response): Promise<void> => {
    const newRole = await this.roleService.createRole(req.body);
    res.status(201).json({ success: true, data: newRole });
  };

  public updateRole = async (req: Request, res: Response): Promise<void> => {
    const updatedRole = await this.roleService.updateRole(req.params.id, req.body);
    res.status(200).json({ success: true, data: updatedRole });
  };

  public deleteRole = async (req: Request, res: Response): Promise<void> => {
    await this.roleService.deleteRole(req.params.id);
    res.status(204).send();
  };
}
