import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import {
  CreateDistributorInput,
  UpdateDistributorInput,
  GetDistributorsQueryInput,
} from '../dtos/distributor.dto';
import { Distributor, items, users } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { and, eq } from 'drizzle-orm';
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
    const distributorCode = `DIS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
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

    const [activeItem] = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.distributorId, id), eq(items.isArchived, false)))
      .limit(1);

    if (activeItem) {
      throw new BadRequestError(
        'Cannot delete distributor as it has connection with active item(s)',
      );
    }

    // Disconnect any users assigned to this distributor
    await db.update(users).set({ distributorId: null }).where(eq(users.distributorId, id));

    await this.distributorRepository.delete(id);
  }
}
