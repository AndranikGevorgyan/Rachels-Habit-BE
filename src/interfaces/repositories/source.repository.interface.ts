import { Source, NewSource } from '../../entities/source.entity';

export interface ISourceRepository {
  findAll(filters?: {
    search?: string;
    sourceCode?: string;
    distributorId?: string;
  }): Promise<Source[]>;
  findById(id: string): Promise<Source | null>;
  findByIdOrThrow(id: string): Promise<Source>;
  create(data: NewSource): Promise<Source>;
  update(id: string, data: Partial<Source>): Promise<Source | null>;
  delete(id: string): Promise<void>;
}
