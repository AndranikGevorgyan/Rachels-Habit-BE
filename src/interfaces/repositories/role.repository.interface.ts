import { Role, NewRole } from '../../entities/role.entity';

export interface IRoleRepository {
  findByName(name: string): Promise<Role | null>;
  findById(id: string): Promise<Role | null>;
  findAll(): Promise<Role[]>;
  create(roleData: NewRole): Promise<Role>;
  update(id: string, updateData: Partial<NewRole>): Promise<Role>;
  delete(id: string): Promise<void>;
}
