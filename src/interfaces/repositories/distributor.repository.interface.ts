import { Distributor, NewDistributor } from '../../entities/distributor.entity';

export interface IDistributorRepository {
  findAll(filters?: { search?: string; distributorCode?: string }): Promise<Distributor[]>;
  findById(id: string): Promise<Distributor | null>;
  findByIdOrThrow(id: string): Promise<Distributor>;
  create(data: NewDistributor): Promise<Distributor>;
  update(id: string, data: Partial<Distributor>): Promise<Distributor | null>;
  delete(id: string): Promise<void>;
}
