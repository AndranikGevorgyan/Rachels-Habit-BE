import { RoleRepository } from '../repositories/role.repository';
import { Role } from '../entities/role.entity';
import { CreateRoleInput, UpdateRoleInput } from '../dtos/role.dto';
import { ConflictError, BadRequestError } from '../shared/errors/app-error';

export class RoleService {
  constructor(private readonly roleRepository: RoleRepository) {}

  async getRoles(): Promise<Role[]> {
    return this.roleRepository.findAll();
  }

  async getRoleById(roleId: string): Promise<Role | null> {
    return this.roleRepository.findById(roleId);
  }

  async createRole(input: CreateRoleInput): Promise<Role> {
    const existing = await this.roleRepository.findByName(input.name);
    if (existing) {
      throw new ConflictError(`Role with name '${input.name}' already exists.`);
    }

    return this.roleRepository.create({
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

    const protectedRoles = ['admin', 'customer', 'distributor', 'warehouse', 'driver'];
    if (input.name && input.name !== role.name && protectedRoles.includes(role.name)) {
      throw new BadRequestError(`Cannot rename the protected system role: '${role.name}'.`);
    }

    return this.roleRepository.update(roleId, input);
  }

  async deleteRole(roleId: string): Promise<void> {
    const role = await this.roleRepository.findById(roleId);
    if (!role) {
      throw new BadRequestError(`Role with ID ${roleId} not found.`);
    }

    const protectedRoles = ['admin', 'customer', 'distributor', 'warehouse', 'driver'];
    if (protectedRoles.includes(role.name)) {
      throw new BadRequestError(`Cannot delete the protected system role: '${role.name}'.`);
    }

    await this.roleRepository.delete(roleId);
  }
}
