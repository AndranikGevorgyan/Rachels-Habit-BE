import { Role, NewRole } from '../../entities/role.entity';

export interface IRoleRepository {
  findByName(name: string): Promise<Role | null>;
  findByCode(code: string): Promise<Role | null>;
  findById(id: string): Promise<Role | null>;
  findByIdOrThrow(id: string): Promise<Role>;
  findAll(
    page: number,
    limit: number,
    filters: { search?: string; roleId?: string; roleCode?: string; includeCustomer?: boolean },
  ): Promise<{ data: Record<string, unknown>[]; total: number }>;
  create(roleData: NewRole): Promise<Role>;
  update(id: string, updateData: Partial<NewRole>): Promise<Role>;
  delete(id: string): Promise<void>;
}
