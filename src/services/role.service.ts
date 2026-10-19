import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { Role } from '../entities/role.entity';
import { CreateRoleInput, UpdateRoleInput } from '../dtos/role.dto';
import { ConflictError, BadRequestError } from '../shared/errors/app-error';
import { SYSTEM_ROLES, SystemRole } from '../shared/constants';
import crypto from 'crypto';

export class RoleService {
  constructor(
    private readonly roleRepository: IRoleRepository,
    private readonly userRepository: IUserRepository,
  ) {}

  async getRoles(
    page: number,
    limit: number,
    filters: { search?: string; roleId?: string; roleCode?: string; includeCustomer?: boolean },
  ): Promise<{ data: Record<string, unknown>[]; total: number }> {
    return this.roleRepository.findAll(page, limit, filters);
  }

  async getRoleById(roleId: string): Promise<Role | null> {
    return this.roleRepository.findById(roleId);
  }

  async createRole(input: CreateRoleInput): Promise<Role> {
    const existing = await this.roleRepository.findByName(input.name);
    if (existing) {
      throw new ConflictError(`Role with name '${input.name}' already exists.`);
    }

    const roleCode = input.roleCode || `ROL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    return this.roleRepository.create({
      roleCode,
      name: input.name,
      description: input.description,
      permissions: input.permissions,
    });
  }

  async updateRole(roleId: string, input: UpdateRoleInput): Promise<Role> {
    const role = await this.roleRepository.findById(roleId);
    if (!role) {
      throw new BadRequestError(`Role with ID ${roleId} not found.`);
    }

    if (input.name && input.name !== role.name) {
      const existing = await this.roleRepository.findByName(input.name);
      if (existing) {
        throw new ConflictError(`Role with name '${input.name}' already exists.`);
      }
    }

    if (input.name && input.name !== role.name && SYSTEM_ROLES.includes(role.name as SystemRole)) {
      throw new BadRequestError(`Cannot rename the protected system role: '${role.name}'.`);
    }

    return this.roleRepository.update(roleId, input);
  }

  async deleteRole(roleId: string): Promise<void> {
    const role = await this.roleRepository.findById(roleId);
    if (!role) {
      throw new BadRequestError(`Role with ID ${roleId} not found.`);
    }

    if (SYSTEM_ROLES.includes(role.name as SystemRole)) {
      throw new BadRequestError(`Cannot delete the protected system role: '${role.name}'.`);
    }

    const { total } = await this.userRepository.findAll(1, 1, { roleId });
    if (total > 0) {
      throw new BadRequestError(
        `Cannot delete role '${role.name}' because it is assigned to ${total} user(s).`,
      );
    }

    await this.roleRepository.delete(roleId);
  }
}
