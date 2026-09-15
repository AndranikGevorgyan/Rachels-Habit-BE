import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import {
  CreateDistributorInput,
  UpdateDistributorInput,
  GetDistributorsQueryInput,
} from '../dtos/distributor.dto';
import { Distributor } from '../entities';
import { NotFoundError } from '../shared/errors/app-error';
import crypto from 'crypto';

export class DistributorService {
  constructor(private readonly distributorRepository: IDistributorRepository) {}

  async getDistributors(filters: GetDistributorsQueryInput): Promise<Distributor[]> {
    return this.distributorRepository.findAll(filters);
  }

  async getDistributorById(id: string): Promise<Distributor> {
    const distributor = await this.distributorRepository.findById(id);
    if (!distributor) {
      throw new NotFoundError(`Distributor with ID ${id} not found`);
    }
    return distributor;
  }

  async createDistributor(input: CreateDistributorInput): Promise<Distributor> {
    const distributorCode = `DIS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    return this.distributorRepository.create({ ...input, distributorCode });
  }

  async updateDistributor(id: string, input: UpdateDistributorInput): Promise<Distributor> {
    const updated = await this.distributorRepository.update(id, input);
    if (!updated) {
      throw new NotFoundError(`Distributor with ID ${id} not found`);
    }
    return updated;
  }

  async deleteDistributor(id: string): Promise<void> {
    const distributor = await this.distributorRepository.findById(id);
    if (!distributor) {
      throw new NotFoundError(`Distributor with ID ${id} not found`);
    }
    await this.distributorRepository.delete(id);
  }
}
